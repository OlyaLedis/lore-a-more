// Stored translations of stories into English, German and Russian. Translations are made when a story is
// written or changed (by an admin, or automatically once TRANSLATE_AUTOMATICALLY is "on"), never while
// someone reads: readers always get the stored text (`forReader`). Each language version is translated
// scene by scene with the original's scene ids, so scenes (and scene-by-scene recordings) stay aligned.
//
// Statuses: the original language is "original"; a translation is "auto" until an admin marks it
// "reviewed". Each translated scene remembers the original text it came from, so when the original
// changes the scene is marked `stale` and the version `needsUpdate`: reviewed or hand-edited text is
// never replaced silently. Hand-edited scenes are re-translated only when the admin confirms
// (`overwriteEdits`). The model call itself is in translate.ts (a Node action).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { scenesOf } from "./scenes";
import { toCard } from "./storyCards";
import { requireAdmin } from "./users";

export const LANGUAGES = ["en", "de", "ru"] as const;
export type Language = (typeof LANGUAGES)[number];
export const language = v.union(v.literal("en"), v.literal("de"), v.literal("ru"));

export const originalOf = (story: Pick<Doc<"stories">, "originalLanguage">): Language => story.originalLanguage ?? "en";
export const targetsOf = (story: Pick<Doc<"stories">, "originalLanguage">) => LANGUAGES.filter((l) => l !== originalOf(story));

const MAX_TEXT = 20000;
const MAX_NAME = 120;

async function translationOf(ctx: QueryCtx, storyId: Id<"stories">, lang: Language) {
  return await ctx.db
    .query("storyTranslations")
    .withIndex("by_storyId_and_language", (q) => q.eq("storyId", storyId).eq("language", lang))
    .unique();
}

// The scenes of the original that have text (picture-only scenes have nothing to translate).
function textScenes(story: Doc<"stories">) {
  return scenesOf(story).filter((s) => s.text.trim());
}

// Whether any scene (or the title) differs from the original it was translated from, or is missing.
function staleness(story: Doc<"stories">, t: Doc<"storyTranslations">) {
  const current = new Map(textScenes(story).map((s) => [s.id, s.text]));
  const scenes = t.scenes
    .filter((s) => current.has(s.sceneId))
    .map((s) => ({ ...s, stale: s.stale || s.source !== current.get(s.sceneId) }));
  const missing = [...current.keys()].some((id) => !scenes.some((s) => s.sceneId === id));
  const titleStale = t.titleSource !== story.title;
  return { scenes, needsUpdate: missing || titleStale || scenes.some((s) => s.stale) };
}

// After the original text of a story changes (approval, an approved edit, an import): its translations'
// changed scenes are marked stale, never replaced. With TRANSLATE_AUTOMATICALLY "on", automatic
// (not hand-edited, not reviewed) scenes and missing languages are then translated again in the background.
export async function originalChanged(ctx: MutationCtx, storyId: Id<"stories">) {
  const story = await ctx.db.get(storyId);
  if (!story || story.status !== "approved") return;
  for (const lang of LANGUAGES) {
    const t = await translationOf(ctx, storyId, lang);
    if (!t) continue;
    if (lang === originalOf(story)) {
      // The story's original language changed: a stored version in it no longer applies.
      await ctx.db.delete(t._id);
      continue;
    }
    const { scenes, needsUpdate } = staleness(story, t);
    await ctx.db.patch(t._id, { scenes, needsUpdate });
  }
  if (process.env.TRANSLATE_AUTOMATICALLY === "on") {
    await ctx.scheduler.runAfter(0, internal.translate.run, { storyId, automatic: true });
  }
}

// --- For the translation action (translate.ts) ---

export const forTranslating = internalQuery({
  args: { storyId: v.id("stories") },
  handler: async (ctx, { storyId }) => {
    const story = await ctx.db.get(storyId);
    if (!story) return null;
    const translations = [];
    for (const lang of targetsOf(story)) translations.push({ language: lang, row: await translationOf(ctx, storyId, lang) });
    const glossary = await ctx.db.query("glossary").withIndex("by_key").take(1000);
    return {
      title: story.title,
      original: originalOf(story),
      targets: targetsOf(story),
      scenes: textScenes(story).map((s) => ({ id: s.id, text: s.text })),
      translations,
      glossary: glossary.map(({ kind, en, de, ru, note }) => ({ kind, en, de, ru, note: note ?? null })),
    };
  },
});

// Stores what the model wrote. Hand-edited scenes (and an edited title) are kept unless the admin
// confirmed replacing them. Any automatic change makes the version "auto" again, to be checked.
export const saveTranslated = internalMutation({
  args: {
    storyId: v.id("stories"),
    language,
    title: v.optional(v.object({ text: v.string(), source: v.string() })),
    scenes: v.array(v.object({ sceneId: v.string(), text: v.string(), source: v.string() })),
    overwriteEdits: v.boolean(),
    model: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang, title, scenes, overwriteEdits, model }) => {
    const story = await ctx.db.get(storyId);
    if (!story || lang === originalOf(story)) return null;
    const existing = await translationOf(ctx, storyId, lang);
    const byId = new Map((existing?.scenes ?? []).map((s) => [s.sceneId, s]));
    for (const s of scenes) {
      const old = byId.get(s.sceneId);
      if (old?.edited && !overwriteEdits) continue;
      byId.set(s.sceneId, { sceneId: s.sceneId, text: s.text.trim(), source: s.source, edited: false, stale: false });
    }
    // In the original's scene order.
    const ordered = textScenes(story).flatMap((s) => (byId.has(s.id) ? [byId.get(s.id)!] : []));
    const keepTitle = existing?.titleEdited && !overwriteEdits;
    const fields = {
      title: title && !keepTitle ? title.text.trim() : (existing?.title ?? ""),
      titleSource: title && !keepTitle ? title.source : (existing?.titleSource ?? ""),
      titleEdited: keepTitle ? true : false,
      scenes: ordered,
      status: "auto" as const,
      model,
      translatedAt: Date.now(),
      lastError: undefined,
    };
    const row = existing ? { ...existing, ...fields } : { storyId, language: lang, needsUpdate: false, ...fields };
    const needsUpdate = staleness(story, row as Doc<"storyTranslations">).needsUpdate;
    if (existing) await ctx.db.patch(existing._id, { ...fields, needsUpdate });
    else await ctx.db.insert("storyTranslations", { storyId, language: lang, ...fields, needsUpdate });
    return null;
  },
});

export const recordError = internalMutation({
  args: { storyId: v.id("stories"), language, error: v.string() },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang, error }) => {
    const existing = await translationOf(ctx, storyId, lang);
    if (existing) await ctx.db.patch(existing._id, { lastError: error.slice(0, 500) });
    else {
      await ctx.db.insert("storyTranslations", {
        storyId, language: lang, status: "auto", needsUpdate: true, title: "", titleSource: "", titleEdited: false, scenes: [], lastError: error.slice(0, 500),
      });
    }
    return null;
  },
});

// --- Readers ---

// The story's languages for the "Read in" switch: the original, and each translation with text.
export const available = query({
  args: { storyId: v.id("stories") },
  returns: v.array(v.object({ language, status: v.union(v.literal("original"), v.literal("auto"), v.literal("reviewed")) })),
  handler: async (ctx, { storyId }) => {
    const story = await ctx.db.get(storyId);
    if (!story || story.status !== "approved") return [];
    const out: { language: Language; status: "original" | "auto" | "reviewed" }[] = [{ language: originalOf(story), status: "original" }];
    for (const lang of targetsOf(story)) {
      const t = await translationOf(ctx, storyId, lang);
      if (t && t.scenes.length > 0) out.push({ language: lang, status: t.status });
    }
    return out.sort((a, b) => LANGUAGES.indexOf(a.language) - LANGUAGES.indexOf(b.language));
  },
});

// The stored translation of a published story, or null (then the original shows).
export const forReader = query({
  args: { storyId: v.id("stories"), language },
  handler: async (ctx, { storyId, language: lang }) => {
    const story = await ctx.db.get(storyId);
    if (!story || story.status !== "approved" || lang === originalOf(story)) return null;
    const t = await translationOf(ctx, storyId, lang);
    if (!t || t.scenes.length === 0) return null;
    return {
      language: lang,
      status: t.status,
      needsUpdate: t.needsUpdate,
      title: t.title || null,
      scenes: t.scenes.map(({ sceneId, text }) => ({ sceneId, text })),
    };
  },
});

// --- Admin ---

// Every published story with the state of each language.
export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const stories = await ctx.db
      .query("stories")
      .withIndex("by_status_and_approvedAt", (q) => q.eq("status", "approved"))
      .order("desc")
      .take(500);
    const out = [];
    for (const story of stories) {
      const languages = [];
      for (const lang of LANGUAGES) {
        if (lang === originalOf(story)) {
          languages.push({ language: lang, state: "original" as const, error: null });
          continue;
        }
        const t = await translationOf(ctx, story._id, lang);
        const state = !t || t.scenes.length === 0 ? ("missing" as const) : t.needsUpdate ? ("needs_update" as const) : t.status;
        languages.push({ language: lang, state, error: t?.lastError ?? null });
      }
      out.push({ story: await toCard(ctx, story), languages });
    }
    return out;
  },
});

// The side-by-side editor: the original's scenes and the translation's, by scene.
export const editor = query({
  args: { storyId: v.id("stories"), language },
  handler: async (ctx, { storyId, language: lang }) => {
    await requireAdmin(ctx);
    const story = await ctx.db.get(storyId);
    if (!story) return null;
    const t = await translationOf(ctx, storyId, lang);
    const byId = new Map((t?.scenes ?? []).map((s) => [s.sceneId, s]));
    return {
      story: { _id: story._id, code: story.code, title: story.title, original: originalOf(story) },
      translation: t
        ? { status: t.status, needsUpdate: t.needsUpdate, title: t.title, titleEdited: t.titleEdited, titleStale: t.titleSource !== story.title, model: t.model ?? null, translatedAt: t.translatedAt ?? null, reviewedAt: t.reviewedAt ?? null, lastError: t.lastError ?? null }
        : null,
      scenes: textScenes(story).map((s) => {
        const tr = byId.get(s.id);
        return {
          sceneId: s.id,
          original: s.text,
          text: tr?.text ?? null,
          edited: tr?.edited ?? false,
          stale: tr ? tr.stale || tr.source !== s.text : false,
          // What the original said when this was translated, to show what changed.
          previousOriginal: tr && tr.source !== s.text ? tr.source : null,
        };
      }),
    };
  },
});

async function editable(ctx: MutationCtx, storyId: Id<"stories">, lang: Language) {
  await requireAdmin(ctx);
  const story = await ctx.db.get(storyId);
  if (!story) throw new ConvexError("Story not found.");
  if (lang === originalOf(story)) throw new ConvexError("That's the story's original language.");
  const t = await translationOf(ctx, storyId, lang);
  if (!t) throw new ConvexError("Translate the story first.");
  return { story, t };
}

// An admin's own wording for a scene: kept from now on, never re-translated without confirming.
export const editScene = mutation({
  args: { storyId: v.id("stories"), language, sceneId: v.string(), text: v.string() },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang, sceneId, text }) => {
    const { story, t } = await editable(ctx, storyId, lang);
    const original = textScenes(story).find((s) => s.id === sceneId);
    if (!original) throw new ConvexError("That scene isn't in the story.");
    const clean = text.trim();
    if (!clean) throw new ConvexError("A scene can't be empty.");
    if (clean.length > MAX_TEXT) throw new ConvexError("That scene is too long.");
    const others = t.scenes.filter((s) => s.sceneId !== sceneId);
    const scene = { sceneId, text: clean, source: original.text, edited: true, stale: false };
    const order = textScenes(story).map((s) => s.id);
    const scenes = [...others, scene].sort((a, b) => order.indexOf(a.sceneId) - order.indexOf(b.sceneId));
    const row = { ...t, scenes };
    await ctx.db.patch(t._id, { scenes, needsUpdate: staleness(story, row).needsUpdate });
    return null;
  },
});

export const editTitle = mutation({
  args: { storyId: v.id("stories"), language, title: v.string() },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang, title }) => {
    const { story, t } = await editable(ctx, storyId, lang);
    const clean = title.trim().replace(/\s+/g, " ");
    if (!clean || clean.length > 200) throw new ConvexError("Please give a title of at most 200 characters.");
    const row = { ...t, title: clean, titleSource: story.title, titleEdited: true };
    await ctx.db.patch(t._id, { title: clean, titleSource: story.title, titleEdited: true, needsUpdate: staleness(story, row).needsUpdate });
    return null;
  },
});

// Checked by an admin. Only when nothing is out of date, so "reviewed" always means the current original.
export const markReviewed = mutation({
  args: { storyId: v.id("stories"), language },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang }) => {
    const { story, t } = await editable(ctx, storyId, lang);
    if (staleness(story, t).needsUpdate) {
      throw new ConvexError("Some scenes (or the title) changed in the original or aren't translated yet. Update them first.");
    }
    await ctx.db.patch(t._id, { status: "reviewed", reviewedAt: Date.now(), needsUpdate: false });
    return null;
  },
});

// Translate now: the missing languages and out-of-date scenes of a story, one language, or one scene.
// Hand-edited text is replaced only with `overwriteEdits` (the admin confirmed).
export const translateNow = mutation({
  args: { storyId: v.id("stories"), language: v.optional(language), sceneId: v.optional(v.string()), overwriteEdits: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { storyId, language: lang, sceneId, overwriteEdits }) => {
    await requireAdmin(ctx);
    const story = await ctx.db.get(storyId);
    if (!story) throw new ConvexError("Story not found.");
    await ctx.scheduler.runAfter(0, internal.translate.run, {
      storyId,
      languages: lang ? [lang] : undefined,
      sceneIds: sceneId ? [sceneId] : undefined,
      overwriteEdits: overwriteEdits ?? false,
      automatic: false,
    });
    return null;
  },
});

// --- Glossary ---

const kind = v.union(v.literal("person"), v.literal("place"), v.literal("creature"), v.literal("object"));

export const glossary = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("glossary").withIndex("by_key").take(1000);
  },
});

function cleanEntry(e: { en: string; de: string; ru: string; note?: string }) {
  const clean = (s: string) => s.trim().replace(/\s+/g, " ");
  const out = { en: clean(e.en), de: clean(e.de), ru: clean(e.ru), note: e.note?.trim() || undefined };
  if (!out.en || !out.de || !out.ru) throw new ConvexError("Give the name in all three languages.");
  if ([out.en, out.de, out.ru].some((s) => s.length > MAX_NAME)) throw new ConvexError(`Names are at most ${MAX_NAME} characters.`);
  return out;
}

export const saveGlossaryEntry = mutation({
  args: { id: v.optional(v.id("glossary")), kind, en: v.string(), de: v.string(), ru: v.string(), note: v.optional(v.string()) },
  returns: v.id("glossary"),
  handler: async (ctx, { id, kind, ...names }) => {
    await requireAdmin(ctx);
    const entry = cleanEntry(names);
    const key = entry.en.toLowerCase();
    const same = await ctx.db.query("glossary").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (same && same._id !== id) throw new ConvexError(`“${same.en}” is already in the glossary.`);
    if (id) {
      if (!(await ctx.db.get(id))) throw new ConvexError("Entry not found.");
      await ctx.db.replace(id, { kind, ...entry, key });
      return id;
    }
    return await ctx.db.insert("glossary", { kind, ...entry, key });
  },
});

export const removeGlossaryEntry = mutation({
  args: { id: v.id("glossary") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    await ctx.db.delete(id);
    return null;
  },
});
