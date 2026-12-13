// Postcards from approved recordings (voice-postcards-spec.md, Phase 2). The builder (S7) reads what it
// needs with `builder`; "Download PDF" (S8) saves the postcard with `save`, then uploads the front, back
// and PDF it drew in the browser and attaches them with `attachFiles`. Anyone signed in can make a postcard
// from a public approved recording (a family member's reading, say); a link-only one only by the person who
// recorded it. The front is always one of the story's own pictures; the postcard belongs to its maker.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { creditsOf } from "./illustrators";
import { scenesOf } from "./scenes";
import { requireUser } from "./users";

export const MAX_MESSAGE = 300;
const MAX_PLACE = 100;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PDF_BYTES = 30 * 1024 * 1024;

// An approved, not deleted recording the signed-in person may put on a postcard: their own, or anyone's
// public one. Otherwise an error that looks the same whatever the reason.
async function usableRecording(ctx: QueryCtx, recordingId: Id<"recordings">) {
  const user = await requireUser(ctx);
  const recording = await ctx.db.get(recordingId);
  const allowed = recording && (recording.userId === user._id || recording.visibility === "public");
  if (!recording || !allowed || recording.deletedAt) throw new ConvexError("Recording not found.");
  if (recording.status !== "approved") throw new ConvexError("Only published recordings can go on a postcard.");
  const story = await ctx.db.get(recording.storyId);
  if (!story || story.status !== "approved") throw new ConvexError("This story is no longer available.");
  return { user, recording, story };
}

// The story's pictures that can go on the front: each picture once, the cover first.
function frontChoices(story: Doc<"stories">) {
  const pictures: { storageId: Id<"_storage">; alt: string }[] = [];
  const add = (storageId: Id<"_storage">, alt: string) => {
    if (!pictures.some((p) => p.storageId === storageId)) pictures.push({ storageId, alt });
  };
  // A placeholder tile borrowed from another story isn't this story's picture.
  if (story.cover?.kind === "image" && !story.cover.placeholder) add(story.cover.storageId, story.cover.alt);
  for (const scene of scenesOf(story)) for (const ill of scene.illustrations) add(ill.storageId, ill.alt);
  return pictures;
}

// S7: everything the builder needs.
// null when it can't become a postcard (someone else's link-only one, not approved, deleted, or a bad link), so the page can
// say so instead of failing.
export const builder = query({
  args: { recordingId: v.string() },
  handler: async (ctx, args) => {
    const recordingId = ctx.db.normalizeId("recordings", args.recordingId);
    if (!recordingId) return null;
    let owned;
    try {
      owned = await usableRecording(ctx, recordingId);
    } catch {
      return null;
    }
    const { recording, story } = owned;
    const pictures = [];
    for (const p of frontChoices(story)) {
      const url = await ctx.storage.getUrl(p.storageId);
      if (url) pictures.push({ ...p, url });
    }
    const [illustrator] = await creditsOf(ctx, story._id);
    return {
      recording: { _id: recording._id, shareSlug: recording.shareSlug, narratorName: recording.narratorName },
      story: { _id: story._id, code: story.code, title: story.title, place: story.location?.place ?? null, location: story.location ? { lat: story.location.lat, lng: story.location.lng } : null },
      pictures,
      illustrator: illustrator ? { name: illustrator.name } : null,
    };
  },
});

// Saves the postcard's choices (S8). Called again with `postcardId` after a change, it updates the same
// postcard and drops its old print files.
export const save = mutation({
  args: {
    postcardId: v.optional(v.id("postcards")),
    recordingId: v.id("recordings"),
    illustrationId: v.id("_storage"),
    message: v.string(),
    placeName: v.string(),
    visitDate: v.string(),
    showMap: v.boolean(),
  },
  returns: v.id("postcards"),
  handler: async (ctx, args) => {
    const { user, recording, story } = await usableRecording(ctx, args.recordingId);
    if (!frontChoices(story).some((p) => p.storageId === args.illustrationId)) {
      throw new ConvexError("Please choose one of the story's pictures for the front.");
    }
    const message = args.message.trim();
    if (message.length > MAX_MESSAGE) throw new ConvexError(`The message is at most ${MAX_MESSAGE} characters.`);
    const placeName = args.placeName.trim().replace(/\s+/g, " ");
    if (placeName.length > MAX_PLACE) throw new ConvexError(`The place is at most ${MAX_PLACE} characters.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.visitDate)) throw new ConvexError("Please give a date.");
    const [illustrator] = await creditsOf(ctx, story._id);
    const fields = {
      recordingId: recording._id,
      userId: user._id,
      illustrationId: args.illustrationId,
      illustratorId: illustrator?._id,
      message,
      placeName,
      visitDate: args.visitDate,
      showMap: args.showMap,
    };
    if (args.postcardId) {
      const old = await ctx.db.get(args.postcardId);
      if (!old || old.userId !== user._id) throw new ConvexError("Postcard not found.");
      await deleteFiles(ctx, [old.frontImageFileId, old.backImageFileId, old.pdfFileId]);
      await ctx.db.replace(args.postcardId, fields);
      return args.postcardId;
    }
    return await ctx.db.insert("postcards", fields);
  },
});

async function deleteFiles(ctx: MutationCtx, ids: (Id<"_storage"> | undefined)[]) {
  for (const id of ids) if (id) await ctx.storage.delete(id);
}

export const generateUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// The print files drawn in the browser: front and back as PNG, and the two-page PDF.
export const attachFiles = mutation({
  args: { postcardId: v.id("postcards"), front: v.id("_storage"), back: v.id("_storage"), pdf: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { postcardId, front, back, pdf }) => {
    const user = await requireUser(ctx);
    const postcard = await ctx.db.get(postcardId);
    if (!postcard || postcard.userId !== user._id) throw new ConvexError("Postcard not found.");
    for (const [id, type, max] of [
      [front, "image/png", MAX_IMAGE_BYTES],
      [back, "image/png", MAX_IMAGE_BYTES],
      [pdf, "application/pdf", MAX_PDF_BYTES],
    ] as const) {
      const file = await ctx.db.system.get("_storage", id);
      if (!file || file.contentType !== type || file.size > max) throw new ConvexError("The postcard files couldn't be saved. Please try again.");
    }
    await deleteFiles(ctx, [postcard.frontImageFileId, postcard.backImageFileId, postcard.pdfFileId].filter((id) => id !== front && id !== back && id !== pdf));
    await ctx.db.patch(postcardId, { frontImageFileId: front, backImageFileId: back, pdfFileId: pdf });
    return null;
  },
});
