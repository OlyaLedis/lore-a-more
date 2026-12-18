// The curated place-bound legends (src/data/europeanLegends.ts) as real, published StoryPlace stories,
// so each has a page, a permanent code, and appears in search, Home, and the map like any other story.
//
//   node scripts/import-legends.ts            # into your dev deployment
//   node scripts/import-legends.ts --prod     # into production
//
// Importing again updates the same stories (matched by `importId`), keeping their codes, so links
// already shared keep working. The text and source are run through the same checks as a story an
// author writes.
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { cleanStoryInput, searchTextFor, storyInputObject } from "./stories";
import { newStoryCode } from "./storyCodes";
import { cleanCover, filesOf } from "./covers";
import { bodyOf, cleanScenes, deleteUnusedFiles, scenesOf } from "./scenes";
import { scene as sceneValidator, storyCover } from "./schema";
import { storySource } from "./taxonomy";

// The byline on imported legends: the short retellings are ours; the source note names the original.
const BYLINE = "Lore-a-More";

const legend = v.object({
  importId: v.string(),
  story: storyInputObject,
});

// The account that owns imported legends. It has no sign-in (no email or password), so nobody can
// sign in as it; it's found through the legends it already owns.
async function legendsAccount(ctx: MutationCtx): Promise<Id<"users">> {
  const any = await ctx.db
    .query("stories")
    .withIndex("by_importId", (q) => q.gt("importId", ""))
    .first();
  return any?.authorId ?? (await ctx.db.insert("users", { name: BYLINE }));
}

export const importLegends = internalMutation({
  args: { legends: v.array(legend) },
  returns: v.object({ added: v.number(), updated: v.number() }),
  handler: async (ctx, { legends }) => {
    const authorId = await legendsAccount(ctx);
    let added = 0;
    let updated = 0;
    for (const { importId, story } of legends) {
      const existing = await ctx.db
        .query("stories")
        .withIndex("by_importId", (q) => q.eq("importId", importId))
        .unique();
      // The legends file has no pictures. Pictures added later (setPicture) stay with their scene, and the
      // cover stays (one of the scene pictures or a cover of its own), so importing again never wipes them.
      const before = filesOf(existing);
      const kept = existing ? keepPictures(story, existing) : story;
      // The legends file has no "Look for" line: one written later (a story folder, the edit form) stays.
      if (kept.lookFor === undefined && existing?.lookFor) kept.lookFor = existing.lookFor;
      const content = await cleanStoryInput(
        ctx,
        { ...kept, author: BYLINE },
        {
          userId: authorId,
          storyFiles: before,
          placeholderFile: existing?.cover?.kind === "image" && existing.cover.placeholder ? existing.cover.storageId : undefined,
        },
      );
      if (existing) {
        await ctx.db.patch("stories", existing._id, content);
        await deleteUnusedFiles(ctx, before, filesOf(content));
        updated++;
      } else {
        await ctx.db.insert("stories", {
          ...content,
          importId,
          authorId,
          status: "approved",
          approvedAt: Date.now(),
          code: await newStoryCode(ctx),
        });
        added++;
      }
    }
    return { added, updated };
  },
});

function keepPictures(story: Infer<typeof storyInputObject>, existing: Doc<"stories">) {
  const existingScenes = scenesOf(existing);
  const old = new Map(existingScenes.map((scene) => [scene.id, scene.illustrations]));
  // The legends file holds one short scene. A story already loaded in full (scripts/import-story-folders.ts,
  // scripts/load-written-stories.ts) keeps its scenes, and the source its full text was written from, so
  // importing the file again never puts the summary (or the summary's source) back.
  const full = story.scenes.length === 1 && existingScenes.length > 1;
  const scenes = full
    ? existingScenes
    : story.scenes.map((scene) =>
        scene.illustrations.length === 0 && old.has(scene.id) ? { ...scene, illustrations: old.get(scene.id)! } : scene,
      );
  const cover = story.cover.kind === "colors" && existing.cover?.kind === "image" ? existing.cover : story.cover;
  const source = full && existing.source ? existing.source : story.source;
  return { ...story, scenes, cover, source };
}

// Pictures for legends: upload a file to the URL from pictureUploadUrl, then setPicture makes it the
// legend's cover and the illustration after its last scene (replacing an earlier one), or only one of
// the two (`use`), keeping the other as it is. scripts/legend-pictures.ts does both steps.
export const pictureUploadUrl = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => await ctx.storage.generateUploadUrl(),
});

// Finds the story by its legend number (`importId`) or, for a story written in the app, by its code.
export const setPicture = internalMutation({
  args: {
    importId: v.optional(v.string()),
    code: v.optional(v.string()),
    storageId: v.id("_storage"),
    alt: v.string(),
    credit: v.optional(v.string()),
    use: v.optional(v.union(v.literal("cover"), v.literal("illustration"))),
  },
  returns: v.null(),
  handler: async (ctx, { importId, code, storageId, alt, credit, use }) => {
    if ((importId === undefined) === (code === undefined)) throw new ConvexError("Give an importId or a code.");
    const story =
      importId !== undefined
        ? await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique()
        : await ctx.db.query("stories").withIndex("by_code", (q) => q.eq("code", code!.toUpperCase())).unique();
    if (!story) throw new ConvexError(`No story ${importId ?? code}.`);
    const before = filesOf(story);
    const scenes = scenesOf(story);
    const last = scenes.length - 1;
    const picture = { storageId, alt, credit };
    const withPicture =
      use === "cover"
        ? scenes
        : await cleanScenes(
            ctx,
            scenes.map((scene, i) => (i === last ? { ...scene, illustrations: [picture] } : scene)),
          );
    // A cover of its own isn't among the story's pictures; this internal mutation vouches for the upload.
    const cover =
      use === "illustration"
        ? story.cover
        : await cleanCover(
            ctx,
            { kind: "image", ...picture, scale: 1, x: 0, y: 0 },
            { scenes: withPicture, userId: story.authorId, storyFiles: new Set([...before, storageId]) },
          );
    await ctx.db.patch("stories", story._id, { scenes: withPicture, cover });
    await deleteUnusedFiles(ctx, before, filesOf({ scenes: withPicture, cover }));
    return null;
  },
});

// Removes all pictures from one scene of a legend (e.g. an FPO placeholder), and their files unless the
// cover still uses them. Re-imports keep a scene's pictures, so this is the way to take one off.
export const clearScenePictures = internalMutation({
  args: { importId: v.string(), sceneId: v.string() },
  returns: v.number(),
  handler: async (ctx, { importId, sceneId }) => {
    const story = await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique();
    if (!story) throw new ConvexError(`No story ${importId}.`);
    const scenes = scenesOf(story);
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) throw new ConvexError(`${importId} has no scene ${sceneId}.`);
    const before = filesOf(story);
    const cleared = scenes.map((s) => (s.id === sceneId ? { ...s, illustrations: [] } : s));
    await ctx.db.patch("stories", story._id, { scenes: cleared });
    await deleteUnusedFiles(ctx, before, filesOf({ scenes: cleared, cover: story.cover }));
    return scene.illustrations.length;
  },
});

// The legends' pictures with download links, to copy them to another deployment
// (scripts/export-legend-pictures.ts): each legend's cover and the illustration after its text, as
// setPicture puts them.
const pictureOut = v.object({ storageId: v.id("_storage"), url: v.string(), alt: v.string(), credit: v.optional(v.string()) });
export const pictureList = internalQuery({
  args: {},
  returns: v.array(v.object({ importId: v.string(), title: v.string(), cover: v.union(pictureOut, v.null()), illustration: v.union(pictureOut, v.null()) })),
  handler: async (ctx) => {
    const legends = await ctx.db
      .query("stories")
      .withIndex("by_importId", (q) => q.gt("importId", ""))
      .take(1000);
    const out = [];
    for (const story of legends) {
      const withUrl = async (p: { storageId: Id<"_storage">; alt: string; credit?: string } | undefined) => {
        const url = p && (await ctx.storage.getUrl(p.storageId));
        return p && url ? { storageId: p.storageId, url, alt: p.alt, credit: p.credit } : null;
      };
      const scenes = scenesOf(story);
      const illustration = await withUrl(scenes[scenes.length - 1]?.illustrations[0]);
      const cover = await withUrl(story.cover?.kind === "image" ? story.cover : undefined);
      if (cover || illustration) out.push({ importId: story.importId!, title: story.title, cover, illustration });
    }
    return out;
  },
});

// A legend's full text, written from its source (scripts/load-written-stories.ts): its scenes in order, by id,
// replacing the short summary, and the source it was written from. Pictures on a scene with the same id stay,
// and so does the cover. Nothing else about the story changes.
export const replaceText = internalMutation({
  args: {
    importId: v.string(),
    scenes: v.array(v.object({ id: v.string(), text: v.string() })),
    source: storySource,
  },
  returns: v.object({ title: v.string(), scenes: v.number() }),
  handler: async (ctx, { importId, scenes, source }) => {
    const story = await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique();
    if (!story) throw new ConvexError(`No story ${importId}.`);
    if (scenes.length === 0 || scenes.some((s) => !s.text.trim())) throw new ConvexError(`${importId}: every scene needs text.`);
    if (new Set(scenes.map((s) => s.id)).size !== scenes.length) throw new ConvexError(`${importId}: a scene id is given twice.`);
    const detail = source.detail?.trim();
    if (source.kind === "reference" && !detail) throw new ConvexError(`${importId}: the source needs a description.`);
    const pictures = new Map(scenesOf(story).map((s) => [s.id, s.illustrations]));
    const next = scenes.map((s) => ({ id: s.id, text: s.text.trim(), illustrations: pictures.get(s.id) ?? [] }));
    // Pictures on scenes that are gone would be lost: refuse rather than drop them.
    const dropped = scenesOf(story).filter((s) => s.illustrations.length && !next.some((n) => n.id === s.id));
    if (dropped.length) throw new ConvexError(`${importId}: scene ${dropped.map((s) => s.id).join(", ")} has pictures and isn't in the new text.`);
    await ctx.db.patch("stories", story._id, { scenes: next, body: bodyOf(next), source: { ...source, ...(detail ? { detail } : {}) } });
    return { title: story.title, scenes: next.length };
  },
});

// Copying pictures between deployments (scripts/copy-pictures.ts, dev → production): every curated
// legend's scenes and cover, with download links for each file. It only reads.
export const pictureState = internalQuery({
  args: {},
  handler: async (ctx) => {
    const legends = await ctx.db
      .query("stories")
      .withIndex("by_importId", (q) => q.gt("importId", ""))
      .take(1000);
    const url = async (id: Id<"_storage"> | undefined) => (id ? await ctx.storage.getUrl(id) : null);
    const out = [];
    for (const story of legends) {
      const scenes = [];
      for (const s of scenesOf(story)) {
        const illustrations = [];
        for (const i of s.illustrations) illustrations.push({ ...i, url: await url(i.storageId), videoUrl: await url(i.video) });
        scenes.push({ id: s.id, text: s.text, illustrations });
      }
      const cover = story.cover?.kind === "image" ? { ...story.cover, url: await url(story.cover.storageId) } : (story.cover ?? null);
      out.push({ importId: story.importId!, title: story.title, scenes, cover });
    }
    return out;
  },
});

// Sets a legend's pictures (scene by scene, in this scene order) and its cover to what another deployment
// has, keeping this deployment's text for every scene it already has. Files no longer used go. Only for
// copying pictures between deployments; the uploads are vouched for by whoever runs it (internal).
export const copyPictures = internalMutation({
  args: { importId: v.string(), scenes: v.optional(v.array(sceneValidator)), cover: v.optional(v.union(storyCover, v.null())) },
  returns: v.null(),
  handler: async (ctx, { importId, scenes, cover }) => {
    const story = await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique();
    if (!story) throw new ConvexError(`No story ${importId}.`);
    const before = filesOf(story);
    const current = scenesOf(story);
    const text = new Map(current.map((s) => [s.id, s.text]));
    const next = scenes ? scenes.map((s) => ({ ...s, text: text.get(s.id) ?? s.text })) : current;
    const lost = current.filter((s) => s.text.trim() && !next.some((n) => n.id === s.id));
    if (lost.length) throw new ConvexError(`${importId}: scene ${lost.map((s) => s.id).join(", ")} would lose its text.`);
    const nextCover = cover === undefined ? story.cover : (cover ?? undefined);
    await ctx.db.patch("stories", story._id, { scenes: next, body: bodyOf(next), cover: nextCover });
    await deleteUnusedFiles(ctx, before, filesOf({ scenes: next, cover: nextCover }));
    return null;
  },
});

// Every published story with a place, for exporting to Felt (scripts/felt-export.ts).
export const forExport = internalQuery({
  args: {},
  handler: async (ctx) => {
    const stories = await ctx.db
      .query("stories")
      .withIndex("by_status_and_lat", (q) => q.eq("status", "approved").gte("location.lat", -90))
      .take(5000);
    return stories.map((s) => ({
      _id: s._id,
      code: s.code,
      importId: s.importId,
      title: s.title,
      body: s.body,
      category: s.category,
      ageRange: s.ageRange,
      themes: s.themes ?? [],
      location: s.location!,
      source: s.source,
    }));
  },
});

// The app was renamed: puts the current byline on legends that still carry an old one (and on the account
// that owns them), keeping search in step. Running it again changes nothing.
//   npx convex run legends:renameByline '{"from":"Loramore"}'
export const renameByline = internalMutation({
  args: { from: v.string() },
  returns: v.object({ stories: v.number() }),
  handler: async (ctx, { from }) => {
    const legends = await ctx.db
      .query("stories")
      .withIndex("by_importId", (q) => q.gt("importId", ""))
      .take(1000);
    let stories = 0;
    for (const story of legends) {
      if (story.author !== from) continue;
      await ctx.db.patch("stories", story._id, {
        author: BYLINE,
        searchText: searchTextFor({ ...story, author: BYLINE }),
      });
      stories++;
    }
    const account = legends[0] && (await ctx.db.get("users", legends[0].authorId));
    if (account?.name === from) await ctx.db.patch("users", account._id, { name: BYLINE });
    return { stories };
  },
});

// Pictures credited "Placeholder (FPO)" (from a printed book) are not the app's own drawings. This takes
// them off a legend's scenes and cover, keeping their files and a record to put them back
// (`restoreHiddenPictures`), and removes the story's illustrator credits, since nobody in the app drew them.
// The cover falls back to the story's colours unless it's a drawing of its own. Running it again changes nothing.
//   npx convex run legends:hideFpoPictures '{"importId":"legend-94"}'
const isFpo = (credit: string | undefined) => credit?.startsWith("Placeholder (FPO)") === true;

export const hideFpoPictures = internalMutation({
  args: { importId: v.string() },
  returns: v.object({ pictures: v.number(), cover: v.boolean(), illustratorsRemoved: v.number() }),
  handler: async (ctx, { importId }) => {
    const story = await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique();
    if (!story) throw new ConvexError(`No story ${importId}.`);
    let pictures = 0;
    const scenes = [];
    for (const scene of scenesOf(story)) {
      const kept = [];
      for (const [index, ill] of scene.illustrations.entries()) {
        if (!isFpo(ill.credit)) {
          kept.push(ill);
          continue;
        }
        pictures++;
        await ctx.db.insert("hiddenPictures", { storyId: story._id, sceneId: scene.id, index, illustration: ill });
      }
      scenes.push({ ...scene, illustrations: kept });
    }
    const hideCover = story.cover?.kind === "image" && isFpo(story.cover.credit);
    if (hideCover) await ctx.db.insert("hiddenPictures", { storyId: story._id, cover: story.cover });
    if (pictures || hideCover) {
      await ctx.db.patch("stories", story._id, {
        ...(pictures ? { scenes } : {}),
        ...(hideCover ? { cover: { kind: "colors" as const } } : {}),
      });
    }
    let illustratorsRemoved = 0;
    for await (const link of ctx.db.query("storyIllustrators").withIndex("by_storyId", (q) => q.eq("storyId", story._id))) {
      await ctx.db.delete(link._id);
      illustratorsRemoved++;
    }
    return { pictures, cover: hideCover, illustratorsRemoved };
  },
});

// Puts back the pictures `hideFpoPictures` took off (illustrator credits are set again on the story page).
export const restoreHiddenPictures = internalMutation({
  args: { importId: v.string() },
  returns: v.number(),
  handler: async (ctx, { importId }) => {
    const story = await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", importId)).unique();
    if (!story) throw new ConvexError(`No story ${importId}.`);
    const hidden = await ctx.db.query("hiddenPictures").withIndex("by_storyId", (q) => q.eq("storyId", story._id)).take(100);
    const scenes = scenesOf(story).map((s) => ({ ...s, illustrations: [...s.illustrations] }));
    let cover = story.cover;
    for (const row of [...hidden].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
      const scene = scenes.find((s) => s.id === row.sceneId);
      if (row.illustration && scene) scene.illustrations.splice(row.index ?? scene.illustrations.length, 0, row.illustration);
      if (row.cover) cover = row.cover;
      await ctx.db.delete(row._id);
    }
    await ctx.db.patch("stories", story._id, { scenes, cover });
    return hidden.length;
  },
});
