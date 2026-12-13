// A story's text in English, German and Russian. The versions are written and checked by hand, as files
// in the repo (stories/<code>/ru.md, de.md, en.md and meta.json, rules in TRANSLATION.md), and loaded
// with `node scripts/import-translations.ts` (`importStory`). Nothing here translates: there are no
// automatic translations, on the fly or otherwise.
//
// Each version has the title and the text of every scene with text, by the story's own scene ids, so the
// pictures stay where they are in every language. One version is the original (meta.json). The story's
// own text (stories.title / scenes, in `originalLanguage`, default English) still feeds cards, search and
// recordings; the reader's language switch picks between it and these versions (src/storyLanguage.ts).
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, query, type MutationCtx } from "./_generated/server";
import { scenesOf } from "./scenes";

export const LANGUAGES = ["en", "de", "ru"] as const;
export type Language = (typeof LANGUAGES)[number];
export const language = v.union(v.literal("en"), v.literal("de"), v.literal("ru"));

const MAX_TITLE = 200;
const MAX_TEXT = 20000;

const version = v.object({
  language,
  title: v.string(),
  scenes: v.array(v.object({ sceneId: v.string(), text: v.string() })),
});

// Loads a story's language versions from its files, replacing what was stored before (a language whose
// file was removed goes too). Every version must have a title and every scene with text, and nothing else.
export const importStory = internalMutation({
  // A curated legend is found by its `importId` (the same on dev and production, where codes differ).
  args: { code: v.string(), importId: v.optional(v.string()), original: language, versions: v.array(version) },
  returns: v.object({ title: v.string(), languages: v.array(language) }),
  handler: async (ctx, { code, importId, original, versions }) => {
    const story = importId
      ? await ctx.db
          .query("stories")
          .withIndex("by_importId", (q) => q.eq("importId", importId))
          .unique()
      : await ctx.db
          .query("stories")
          .withIndex("by_code", (q) => q.eq("code", code.toUpperCase()))
          .unique();
    if (!story) throw new ConvexError(`${code}: no story with this code.`);
    const expected = scenesOf(story)
      .filter((s) => s.text.trim())
      .map((s) => s.id);

    const seen = new Set<Language>();
    for (const ver of versions) {
      const where = `${code}/${ver.language}.md`;
      if (seen.has(ver.language)) throw new ConvexError(`${where}: given twice.`);
      seen.add(ver.language);
      const title = ver.title.trim();
      if (!title || title.length > MAX_TITLE) throw new ConvexError(`${where}: needs a title of at most ${MAX_TITLE} characters.`);
      const ids = ver.scenes.map((s) => s.sceneId);
      const extra = ids.filter((id) => !expected.includes(id));
      if (extra.length) throw new ConvexError(`${where}: the story has no scene ${extra.join(", ")} with text (it has ${expected.join(", ")}).`);
      const missing = expected.filter((id) => !ids.includes(id));
      if (missing.length) throw new ConvexError(`${where}: scene ${missing.join(", ")} is missing.`);
      if (new Set(ids).size !== ids.length) throw new ConvexError(`${where}: a scene is given twice.`);
      for (const s of ver.scenes) {
        if (!s.text.trim()) throw new ConvexError(`${where}: scene ${s.sceneId} is empty.`);
        if (s.text.length > MAX_TEXT) throw new ConvexError(`${where}: scene ${s.sceneId} is too long.`);
      }
    }
    if (!seen.has(original) && original !== (story.originalLanguage ?? "en")) {
      throw new ConvexError(`${code}: the original (${original}) has no file.`);
    }

    await deleteTranslationsOf(ctx, story._id);
    for (const ver of versions) {
      await ctx.db.insert("storyTranslations", {
        storyId: story._id,
        language: ver.language,
        isOriginal: ver.language === original,
        title: ver.title.trim(),
        // In the story's scene order.
        scenes: expected.map((id) => {
          const s = ver.scenes.find((x) => x.sceneId === id)!;
          return { sceneId: id, text: s.text.trim() };
        }),
        importedAt: Date.now(),
      });
    }
    return { title: story.title, languages: versions.map((x) => x.language) };
  },
});

export async function deleteTranslationsOf(ctx: MutationCtx, storyId: Id<"stories">) {
  for (const lang of LANGUAGES) {
    const row = await ctx.db
      .query("storyTranslations")
      .withIndex("by_storyId_and_language", (q) => q.eq("storyId", storyId).eq("language", lang))
      .unique();
    if (row) await ctx.db.delete(row._id);
  }
}

// A published story's language versions, for the reader's switch. Empty when it has none yet.
export const forReader = query({
  args: { storyId: v.id("stories") },
  returns: v.array(
    v.object({ language, isOriginal: v.boolean(), title: v.string(), scenes: v.array(v.object({ sceneId: v.string(), text: v.string() })) }),
  ),
  handler: async (ctx, { storyId }) => {
    const story = await ctx.db.get(storyId);
    if (!story || story.status !== "approved") return [];
    const out = [];
    for (const lang of LANGUAGES) {
      const row = await ctx.db
        .query("storyTranslations")
        .withIndex("by_storyId_and_language", (q) => q.eq("storyId", storyId).eq("language", lang))
        .unique();
      if (row) out.push({ language: row.language, isOriginal: row.isOriginal, title: row.title, scenes: row.scenes });
    }
    return out;
  },
});

// For `node scripts/story-languages.ts export --all`: every published story's own text.
export const forExport = internalQuery({
  args: {},
  handler: async (ctx) => {
    const out = [];
    for await (const story of ctx.db.query("stories").withIndex("by_status_and_approvedAt", (q) => q.eq("status", "approved"))) {
      out.push({
        code: story.code ?? null,
        importId: story.importId ?? null,
        title: story.title,
        originalLanguage: story.originalLanguage ?? "en",
        scenes: scenesOf(story).map((s) => ({ id: s.id, text: s.text })),
      });
    }
    return out;
  },
});
