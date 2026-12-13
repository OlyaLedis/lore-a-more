// "Your Voice": people reading a story aloud in their own voice (voice-postcards-spec.md).
//
// A recording is made scene by scene: one clip per scene with text (readingScenes.ts), each trimmed of
// the silence at its start and end. Or it's one uploaded file, whose scene changes the person marks by ear
// (`sceneStarts`). Either way playback can follow the text, scene by scene. Recordings sent before scenes
// existed are one file and play without following. Until it's sent, a recording is a draft (one per
// person and story) that keeps its clips, so the person can stop and come back later.
//
// Every sent recording waits for an admin (Review); only approved ones play anywhere. "public" ones are
// listed on the story page; "link" ones open only from their share link, /listen/<shareSlug> (where a
// postcard's QR code points). Deleting a recording removes its audio and narrator name but keeps the row,
// so an old link or printed QR code shows "no longer available" with the story, never an error.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { cardCoverOf } from "./covers";
import { creditsOf } from "./illustrators";
import { readingScenes } from "./readingScenes";
import { scenesOf } from "./scenes";
import { requireAdmin, requireUser } from "./users";

export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
export const MAX_DURATION_SEC = 20 * 60;
// New recordings (drafts) a person may start in a day.
export const MAX_PER_DAY = 10;
const MAX_NAME = 60;
const MAX_REASON = 300;
// How many recordings a list shows at once.
const MAX_LISTED = 100;

const language = v.union(v.literal("en"), v.literal("de"), v.literal("ru"));
const visibility = v.union(v.literal("public"), v.literal("link"));

// Browsers name the same audio differently: Chrome records audio/webm, Safari audio/mp4, an .m4a upload
// may be audio/x-m4a, and an .mp4 or .webm file may say video/… even when it holds only sound.
export function isAudioType(type: string | undefined) {
  if (!type) return false;
  const base = type.split(";")[0].trim().toLowerCase();
  return base.startsWith("audio/") || base === "video/mp4" || base === "video/webm";
}

// 16 characters from a 32-letter alphabet (80 random bits): unguessable, and safe in a URL.
const SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
function randomSlug() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => SLUG_ALPHABET[b % SLUG_ALPHABET.length]).join("");
}

async function uniqueSlug(ctx: MutationCtx) {
  for (;;) {
    const slug = randomSlug();
    const taken = await ctx.db.query("recordings").withIndex("by_shareSlug", (q) => q.eq("shareSlug", slug)).unique();
    if (!taken) return slug;
  }
}

async function checkAudioFile(ctx: MutationCtx, id: Id<"_storage">) {
  const file = await ctx.db.system.get("_storage", id);
  if (!file) throw new ConvexError("The recording is missing. Please record it again.");
  if (!isAudioType(file.contentType)) throw new ConvexError("That file isn't a sound recording.");
  if (file.size > MAX_AUDIO_BYTES) throw new ConvexError("Recordings must be 20 MB or smaller.");
}

async function publishedStory(ctx: QueryCtx, storyId: Id<"stories">) {
  const story = await ctx.db.get(storyId);
  if (!story || story.status !== "approved") throw new ConvexError("Story not found.");
  return story;
}

// The person's draft for a story, if there is one.
async function draftOf(ctx: QueryCtx, userId: Id<"users">, storyId: Id<"stories">) {
  const mine = await ctx.db.query("recordings").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").take(500);
  return mine.find((r) => r.storyId === storyId && r.status === "draft" && !r.deletedAt) ?? null;
}

// The draft to add to, made on the first clip or upload (that's when the daily limit counts).
async function draftToEdit(ctx: MutationCtx, user: Doc<"users">, storyId: Id<"stories">) {
  const existing = await draftOf(ctx, user._id, storyId);
  if (existing) return existing;
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const today = await ctx.db
    .query("recordings")
    .withIndex("by_userId", (q) => q.eq("userId", user._id).gt("_creationTime", since))
    .take(MAX_PER_DAY);
  if (today.length >= MAX_PER_DAY) {
    throw new ConvexError(`You can start at most ${MAX_PER_DAY} recordings a day. Please try again tomorrow.`);
  }
  const id = await ctx.db.insert("recordings", {
    storyId,
    userId: user._id,
    narratorName: "",
    language: "en",
    durationSec: 0,
    visibility: "public",
    status: "draft",
    shareSlug: await uniqueSlug(ctx),
    consentGiven: false,
    containsChildVoice: false,
  });
  return (await ctx.db.get(id))!;
}

const clipLength = (c: { trimStart: number; trimEnd: number }) => Math.max(0, c.trimEnd - c.trimStart);

// Upload a clip or file first, then pass its storage id.
export const generateUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// Saves one scene's clip in the person's draft for the story (making the draft if needed), replacing an
// earlier take of that scene. Recording scene by scene replaces an uploaded file.
export const saveClip = mutation({
  args: {
    storyId: v.id("stories"),
    sceneIndex: v.number(),
    audioFileId: v.id("_storage"),
    durationSec: v.number(),
    trimStart: v.number(),
    trimEnd: v.number(),
  },
  returns: v.id("recordings"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const story = await publishedStory(ctx, args.storyId);
    if (!readingScenes(scenesOf(story)).some((s) => s.sceneIndex === args.sceneIndex)) throw new ConvexError("That scene isn't in the story.");
    await checkAudioFile(ctx, args.audioFileId);
    if (!(args.durationSec > 0) || args.durationSec > MAX_DURATION_SEC) throw new ConvexError("Each scene can be at most 20 minutes long.");
    const trimStart = Math.max(0, args.trimStart);
    const trimEnd = Math.min(args.durationSec, args.trimEnd);
    if (!(trimEnd > trimStart)) throw new ConvexError("We couldn't hear anything in this take. Please record it again.");

    const draft = await draftToEdit(ctx, user, story._id);
    // An earlier take of this scene is replaced, and its file deleted.
    for (const c of draft.sceneClips ?? []) {
      if (c.sceneIndex === args.sceneIndex && c.audioFileId !== args.audioFileId) await ctx.storage.delete(c.audioFileId);
    }
    const clips = (draft.sceneClips ?? []).filter((c) => c.sceneIndex !== args.sceneIndex);
    clips.push({ sceneIndex: args.sceneIndex, audioFileId: args.audioFileId, durationSec: args.durationSec, trimStart, trimEnd });
    clips.sort((a, b) => a.sceneIndex - b.sceneIndex);
    const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
    if (total > MAX_DURATION_SEC) throw new ConvexError("A recording can be at most 20 minutes long in all.");
    if (draft.audioFileId) await ctx.storage.delete(draft.audioFileId);
    await ctx.db.patch(draft._id, { sceneClips: clips, audioFileId: undefined, sceneStarts: undefined, durationSec: total });
    return draft._id;
  },
});

// Saves an uploaded file as the draft's recording, replacing any clips. Its scenes are marked next.
export const saveUpload = mutation({
  args: { storyId: v.id("stories"), audioFileId: v.id("_storage"), durationSec: v.number() },
  returns: v.id("recordings"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const story = await publishedStory(ctx, args.storyId);
    await checkAudioFile(ctx, args.audioFileId);
    if (!(args.durationSec > 0)) throw new ConvexError("The recording is empty.");
    if (args.durationSec > MAX_DURATION_SEC) throw new ConvexError("Recordings can be at most 20 minutes long.");
    const draft = await draftToEdit(ctx, user, story._id);
    for (const c of draft.sceneClips ?? []) await ctx.storage.delete(c.audioFileId);
    if (draft.audioFileId && draft.audioFileId !== args.audioFileId) await ctx.storage.delete(draft.audioFileId);
    await ctx.db.patch(draft._id, { audioFileId: args.audioFileId, durationSec: args.durationSec, sceneClips: undefined, sceneStarts: undefined });
    return draft._id;
  },
});

// "Mark the scenes" for an uploaded file: where each reading scene starts, in order, the first at 0.
export const saveSceneMarks = mutation({
  args: { recordingId: v.id("recordings"), sceneStarts: v.array(v.number()) },
  returns: v.null(),
  handler: async (ctx, { recordingId, sceneStarts }) => {
    const user = await requireUser(ctx);
    const r = await ctx.db.get(recordingId);
    if (!r || r.userId !== user._id || r.status !== "draft" || r.deletedAt || !r.audioFileId) throw new ConvexError("Recording not found.");
    const story = await publishedStory(ctx, r.storyId);
    if (sceneStarts.length !== readingScenes(scenesOf(story)).length) throw new ConvexError("Please mark every scene.");
    const ok = sceneStarts.every((t, i) => (i === 0 ? t === 0 : t > sceneStarts[i - 1]) && t < r.durationSec + 1);
    if (!ok) throw new ConvexError("The scene marks are out of order. Please mark them again.");
    await ctx.db.patch(recordingId, { sceneStarts });
    return null;
  },
});

// "Delete this take": takes one scene's clip out of the person's draft and deletes its file. The scene is
// then not recorded yet; a draft left with nothing in it goes entirely.
export const removeClip = mutation({
  args: { storyId: v.id("stories"), sceneIndex: v.number() },
  returns: v.null(),
  handler: async (ctx, { storyId, sceneIndex }) => {
    const user = await requireUser(ctx);
    const draft = await draftOf(ctx, user._id, storyId);
    const clip = draft?.sceneClips?.find((c) => c.sceneIndex === sceneIndex);
    if (!draft || !clip) throw new ConvexError("That take is already gone.");
    await ctx.storage.delete(clip.audioFileId);
    const clips = (draft.sceneClips ?? []).filter((c) => c.sceneIndex !== sceneIndex);
    if (clips.length === 0 && !draft.audioFileId) {
      await ctx.db.delete(draft._id);
      return null;
    }
    await ctx.db.patch(draft._id, { sceneClips: clips, durationSec: clips.reduce((sum, c) => sum + clipLength(c), 0) });
    return null;
  },
});

// What's missing before a draft can be sent: the reading scenes without a clip (or, for an upload,
// whether its scenes are marked).
function missingScenes(r: Doc<"recordings">, story: Doc<"stories">) {
  const scenes = readingScenes(scenesOf(story));
  if (r.audioFileId) return r.sceneStarts?.length === scenes.length ? [] : scenes.map((s) => s.sceneIndex);
  const done = new Set((r.sceneClips ?? []).map((c) => c.sceneIndex));
  return scenes.filter((s) => !done.has(s.sceneIndex)).map((s) => s.sceneIndex);
}

// Sends a finished draft for review.
export const submit = mutation({
  args: {
    recordingId: v.id("recordings"),
    narratorName: v.string(),
    language,
    visibility,
    consentGiven: v.boolean(),
    containsChildVoice: v.boolean(),
    parentConsentGiven: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const r = await ctx.db.get(args.recordingId);
    if (!r || r.userId !== user._id || r.status !== "draft" || r.deletedAt) throw new ConvexError("Recording not found.");
    const story = await publishedStory(ctx, r.storyId);
    if (missingScenes(r, story).length > 0) {
      throw new ConvexError(r.audioFileId ? "Please mark the scenes first." : "Please record every scene first.");
    }
    const narratorName = args.narratorName.trim().replace(/\s+/g, " ");
    if (!narratorName) throw new ConvexError("Please give the narrator's name.");
    if (narratorName.length > MAX_NAME) throw new ConvexError(`The name is at most ${MAX_NAME} characters.`);
    if (!args.consentGiven) throw new ConvexError("Please agree that Lore-a-More may store and play this recording.");
    if (args.containsChildVoice && !args.parentConsentGiven) {
      throw new ConvexError("A child's voice needs a parent's or guardian's agreement.");
    }
    await ctx.db.patch(r._id, {
      narratorName,
      language: args.language,
      visibility: args.visibility,
      consentGiven: true,
      containsChildVoice: args.containsChildVoice,
      parentConsentGiven: args.containsChildVoice ? true : undefined,
      status: "pending",
      submittedAt: Date.now(),
    });
    return null;
  },
});

// The record page: the person's draft for this story, with each clip playable, or null.
export const draftFor = query({
  args: { storyId: v.id("stories") },
  handler: async (ctx, { storyId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const draft = await draftOf(ctx, userId, storyId);
    if (!draft) return null;
    return {
      _id: draft._id,
      clips: await Promise.all(
        (draft.sceneClips ?? []).map(async (c) => ({ sceneIndex: c.sceneIndex, trimStart: c.trimStart, trimEnd: c.trimEnd, url: await ctx.storage.getUrl(c.audioFileId) })),
      ),
      upload: draft.audioFileId ? { url: await ctx.storage.getUrl(draft.audioFileId), durationSec: draft.durationSec, sceneStarts: draft.sceneStarts ?? null } : null,
    };
  },
});

// The narrator name to suggest: the one used last time, if any.
export const lastNarratorName = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const last = await ctx.db.query("recordings").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").take(20);
    return last.find((r) => !r.deletedAt && r.narratorName)?.narratorName ?? null;
  },
});

// What plays, as parts in order: one per clip (a pause goes between clips), or one file cut at the
// marked scene changes (played straight through), or one file with no scenes (recordings from before).
// `sceneIndex` is null when the recording doesn't follow the text.
export type PlaybackPart = { url: string; start: number; end: number; sceneIndex: number | null };

async function playbackOf(ctx: QueryCtx, r: Doc<"recordings">): Promise<PlaybackPart[] | null> {
  if (r.deletedAt) return null;
  if (r.sceneClips?.length) {
    const parts = [];
    for (const c of r.sceneClips) {
      const url = await ctx.storage.getUrl(c.audioFileId);
      if (!url) return null;
      parts.push({ url, start: c.trimStart, end: c.trimEnd, sceneIndex: c.sceneIndex });
    }
    return parts;
  }
  if (!r.audioFileId) return null;
  const url = await ctx.storage.getUrl(r.audioFileId);
  if (!url) return null;
  if (!r.sceneStarts?.length) return [{ url, start: 0, end: r.durationSec, sceneIndex: null }];
  // Scene numbers come from the story's reading scenes, in order.
  const story = await ctx.db.get(r.storyId);
  const scenes = story ? readingScenes(scenesOf(story)) : [];
  const starts = r.sceneStarts;
  return starts.map((start, i) => ({ url, start, end: starts[i + 1] ?? r.durationSec, sceneIndex: scenes[i]?.sceneIndex ?? null }));
}

const part = v.object({ url: v.string(), start: v.number(), end: v.number(), sceneIndex: v.union(v.number(), v.null()) });

// The story's reading scenes with their pictures, for playback that follows the text.
async function scenesForListening(ctx: QueryCtx, story: Doc<"stories">) {
  const out = [];
  for (const s of readingScenes(scenesOf(story))) {
    const url = s.picture ? await ctx.storage.getUrl(s.picture.storageId) : null;
    out.push({ sceneIndex: s.sceneIndex, text: s.text, picture: s.picture && url ? { url, alt: s.picture.alt } : null });
  }
  return out;
}

// S1 and S2: a story's approved public recordings, newest first. Link-only ones never appear.
export const forStory = query({
  args: { storyId: v.id("stories") },
  returns: v.array(
    v.object({ _id: v.id("recordings"), narratorName: v.string(), language, durationSec: v.number(), parts: v.array(part), shareSlug: v.string() }),
  ),
  handler: async (ctx, { storyId }) => {
    const story = await ctx.db.get(storyId);
    if (!story || story.status !== "approved") return [];
    const rows = await ctx.db
      .query("recordings")
      .withIndex("by_storyId_and_status", (q) => q.eq("storyId", storyId).eq("status", "approved"))
      .order("desc")
      .take(MAX_LISTED);
    const out = [];
    for (const r of rows) {
      if (r.visibility !== "public") continue;
      const parts = await playbackOf(ctx, r);
      if (!parts) continue;
      out.push({ _id: r._id, narratorName: r.narratorName, language: r.language, durationSec: r.durationSec, parts, shareSlug: r.shareSlug });
    }
    return out;
  },
});

async function storyForListening(ctx: QueryCtx, storyId: Id<"stories">) {
  const story = await ctx.db.get(storyId);
  if (!story || story.status !== "approved") return null;
  return {
    _id: story._id,
    code: story.code,
    title: story.title,
    picture: await cardCoverOf(ctx, story),
    illustrators: (await creditsOf(ctx, story._id)).map(({ name, slug }) => ({ name, slug })),
    scenes: await scenesForListening(ctx, story),
  };
}

// S6, /listen/<shareSlug>: open to everyone, no sign-in. An approved recording (public or link-only)
// plays; anything else (a draft, pending, rejected, unpublished, deleted, or an unknown link) gives
// `recording: null`, with the story when there is one, for the "no longer available" page.
export const listen = query({
  args: { shareSlug: v.string() },
  handler: async (ctx, { shareSlug }) => {
    const r = await ctx.db
      .query("recordings")
      .withIndex("by_shareSlug", (q) => q.eq("shareSlug", shareSlug.trim().toLowerCase()))
      .unique();
    if (!r) return { recording: null, story: null };
    const story = await storyForListening(ctx, r.storyId);
    const parts = r.status === "approved" ? await playbackOf(ctx, r) : null;
    if (!parts || !story) return { recording: null, story };
    return {
      recording: {
        narratorName: r.narratorName,
        language: r.language,
        durationSec: r.durationSec,
        parts,
        // Link-only pages ask search engines not to index them.
        linkOnly: r.visibility === "link",
      },
      story,
    };
  },
});

async function withStory(ctx: QueryCtx, r: Doc<"recordings">) {
  const story = await ctx.db.get(r.storyId);
  const scenes = story ? readingScenes(scenesOf(story)) : [];
  return {
    _id: r._id,
    _creationTime: r._creationTime,
    submittedAt: r.submittedAt ?? r._creationTime,
    narratorName: r.narratorName,
    language: r.language,
    durationSec: r.durationSec,
    visibility: r.visibility,
    status: r.status,
    rejectionReason: r.rejectionReason ?? null,
    shareSlug: r.shareSlug,
    containsChildVoice: r.containsChildVoice,
    parts: r.status === "draft" ? null : await playbackOf(ctx, r),
    // For drafts: how far along they are.
    scenesDone: r.audioFileId ? (r.sceneStarts ? scenes.length : 0) : (r.sceneClips ?? []).length,
    scenesTotal: scenes.length,
    story: story ? { _id: story._id, code: story.code, title: story.title } : null,
  };
}

// S4: the signed-in person's own recordings and drafts, newest first. They can hear their own while
// it waits for review.
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("recordings")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(MAX_LISTED * 2);
    return await Promise.all(rows.filter((r) => !r.deletedAt).map((r) => withStory(ctx, r)));
  },
});

function filesOf(r: Doc<"recordings">) {
  return [r.audioFileId, ...(r.sceneClips ?? []).map((c) => c.audioFileId)].filter((id): id is Id<"_storage"> => id !== undefined);
}

// Deletes the audio and the narrator's name; the row stays so old links say "no longer available".
// A draft, never shared, goes entirely.
async function deleteRecording(ctx: MutationCtx, r: Doc<"recordings">) {
  for (const id of filesOf(r)) await ctx.storage.delete(id);
  if (r.status === "draft") await ctx.db.delete(r._id);
  else await ctx.db.patch(r._id, { audioFileId: undefined, sceneClips: undefined, narratorName: "", deletedAt: Date.now() });
}

export const remove = mutation({
  args: { id: v.id("recordings") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const r = await ctx.db.get(id);
    if (!r || r.userId !== user._id || r.deletedAt) throw new ConvexError("Recording not found.");
    await deleteRecording(ctx, r);
    return null;
  },
});

// When a story is deleted, its recordings go too (called from stories.remove).
export async function deleteRecordingsOf(ctx: MutationCtx, storyId: Id<"stories">) {
  for (const s of ["draft", "pending", "approved", "rejected"] as const) {
    for await (const r of ctx.db.query("recordings").withIndex("by_storyId_and_status", (q) => q.eq("storyId", storyId).eq("status", s))) {
      for (const id of filesOf(r)) await ctx.storage.delete(id);
      await ctx.db.delete(r._id);
    }
  }
}

// The story page, for the signed-in person only: their own recordings of this story that wait for review,
// so they see that what they sent was saved. Empty for guests and for everyone else's recordings.
export const myPendingForStory = query({
  args: { storyId: v.id("stories") },
  returns: v.array(v.object({ _id: v.id("recordings"), narratorName: v.string(), submittedAt: v.union(v.number(), v.null()) })),
  handler: async (ctx, { storyId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const pending = await ctx.db
      .query("recordings")
      .withIndex("by_storyId_and_status", (q) => q.eq("storyId", storyId).eq("status", "pending"))
      .take(200);
    return pending
      .filter((r) => r.userId === userId && !r.deletedAt)
      .map((r) => ({ _id: r._id, narratorName: r.narratorName, submittedAt: r.submittedAt ?? null }));
  },
});

// For the admin badge in the menu: how many recordings wait for review (up to 99), or null for anyone
// who isn't an admin (no error, so the menu can ask on every page).
export const pendingCount = query({
  args: {},
  returns: v.union(v.number(), v.null()),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user?.isAdmin) return null;
    const pending = await ctx.db
      .query("recordings")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .take(100);
    return Math.min(pending.filter((r) => !r.deletedAt).length, 99);
  },
});

// S5: the moderation queue, one status at a time (oldest first for pending, newest first otherwise).
export const queue = query({
  args: { status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")) },
  handler: async (ctx, { status }) => {
    await requireAdmin(ctx);
    const rows = await ctx.db
      .query("recordings")
      .withIndex("by_status", (q) => q.eq("status", status))
      .order(status === "pending" ? "asc" : "desc")
      .take(MAX_LISTED * 2);
    return await Promise.all(rows.filter((r) => !r.deletedAt).map((r) => withStory(ctx, r)));
  },
});

// Approve, reject (with a reason the person sees), or later unpublish an approved recording (reject it).
export const review = mutation({
  args: { id: v.id("recordings"), decision: v.union(v.literal("approved"), v.literal("rejected")), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, decision, reason }) => {
    const admin = await requireAdmin(ctx);
    const r = await ctx.db.get(id);
    if (!r || r.deletedAt || r.status === "draft") throw new ConvexError("Recording not found.");
    const why = reason?.trim() || undefined;
    if (decision === "rejected" && !why) throw new ConvexError("Please give a reason. The person who sent it will see it.");
    if (why && why.length > MAX_REASON) throw new ConvexError(`The reason is at most ${MAX_REASON} characters.`);
    await ctx.db.patch(id, {
      status: decision,
      rejectionReason: decision === "rejected" ? why : undefined,
      reviewedAt: Date.now(),
      reviewedBy: admin._id,
    });
    return null;
  },
});
