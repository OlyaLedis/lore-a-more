"use node";
// The model call behind stored translations (convex/translations.ts). For each target language it sends
// the whole story (so names, tone and rhythm stay consistent) with the glossary, and asks for the scenes
// that need translating, by scene id, as JSON; it stores the result scene by scene. The API key is only
// on the server (ANTHROPIC_API_KEY in the Convex deployment's environment).
import Anthropic from "@anthropic-ai/sdk";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

// The strongest model available to us (chosen December 2026).
export const MODEL = "claude-fable-5-1";

const NAMES = { en: "English", de: "German", ru: "Russian" } as const;
type Lang = keyof typeof NAMES;

// The translation brief, as given (the target language filled in).
export function systemPrompt(target: Lang) {
  return `You translate local legends for an app where parents read or tell stories to children (about 5–10). Write natural, warm, simple ${NAMES[target]} that sounds good read aloud: short sentences, a storytelling rhythm, no bureaucratic or overly modern words. Translate faithfully: never add, remove or change events, facts, names, places, dates or the ending. Do not explain or comment. Keep the story's opening and closing formulas, rendered in a natural traditional style for the target language. Use the glossary for all names exactly.`;
}

type Glossary = { kind: string; en: string; de: string; ru: string; note: string | null }[];

export function userMessage(args: {
  original: Lang
  target: Lang
  title: string
  scenes: { id: string; text: string }[]
  wanted: string[]
  wantTitle: boolean
  glossary: Glossary
}) {
  const glossary = args.glossary.length
    ? args.glossary
        .map((g) => `- ${g[args.original]} (${g.kind}) → ${g[args.target]}${g.note ? ` — ${g.note}` : ""}`)
        .join("\n")
    : "(no entries)";
  const story = args.scenes.map((s) => `<scene id="${s.id}">\n${s.text}\n</scene>`).join("\n\n");
  return [
    `Original language: ${NAMES[args.original]}. Translate into ${NAMES[args.target]}.`,
    ``,
    `Glossary (use these spellings exactly):`,
    glossary,
    ``,
    `Title: ${args.title}`,
    ``,
    `The whole story, scene by scene, for context:`,
    story,
    ``,
    `Translate ${args.wantTitle ? "the title and " : ""}these scenes: ${args.wanted.join(", ")}.`,
    `Return each scene by its id. Keep each scene's paragraph breaks (blank lines) where the original has them.`,
  ].join("\n");
}

const schema = {
  type: "object",
  properties: {
    title: { type: "string" },
    scenes: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, text: { type: "string" } },
        required: ["id", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "scenes"],
  additionalProperties: false,
};

export const run = internalAction({
  args: {
    storyId: v.id("stories"),
    languages: v.optional(v.array(v.union(v.literal("en"), v.literal("de"), v.literal("ru")))),
    sceneIds: v.optional(v.array(v.string())),
    overwriteEdits: v.optional(v.boolean()),
    // In the background after a change: only scenes that are automatic, never reviewed versions.
    automatic: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, { storyId, languages, sceneIds, overwriteEdits = false, automatic }) => {
    const data = await ctx.runQuery(internal.translations.forTranslating, { storyId });
    if (!data || data.scenes.length === 0) return null;
    const client = new Anthropic();

    for (const { language: target, row } of data.translations) {
      if (languages && !languages.includes(target)) continue;
      if (automatic && row?.status === "reviewed") continue;
      const done = new Map((row?.scenes ?? []).map((s) => [s.sceneId, s]));
      const wanted = data.scenes
        .filter((s) => {
          if (sceneIds) return sceneIds.includes(s.id);
          const t = done.get(s.id);
          if (!t) return true;
          if (t.edited && !overwriteEdits) return false;
          return t.stale || t.source !== s.text;
        })
        .map((s) => s.id);
      const wantTitle = !sceneIds && (!row || !row.title || (row.titleSource !== data.title && (!row.titleEdited || overwriteEdits)));
      if (wanted.length === 0 && !wantTitle) continue;

      try {
        const stream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 64000,
          // Thinking is always on for this model; effort sets how carefully.
          output_config: { effort: "high", format: { type: "json_schema", schema } },
          // If a safety check declines (a dark legend), Anthropic's recommended fallback model translates.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: systemPrompt(target),
          messages: [
            {
              role: "user",
              content: userMessage({ original: data.original, target, title: data.title, scenes: data.scenes, wanted: wanted.length ? wanted : [], wantTitle, glossary: data.glossary }),
            },
          ],
        });
        const message = await stream.finalMessage();
        if (message.stop_reason === "refusal") throw new Error("The model declined to translate this story.");
        if (message.stop_reason === "max_tokens") throw new Error("The translation was cut off (too long).");
        const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        const out = JSON.parse(text) as { title: string; scenes: { id: string; text: string }[] };
        const got = new Map(out.scenes.map((s) => [s.id, s.text]));
        const missing = wanted.filter((id) => !got.get(id)?.trim());
        if (missing.length) throw new Error(`The translation left out scene ${missing.join(", ")}.`);
        await ctx.runMutation(internal.translations.saveTranslated, {
          storyId,
          language: target,
          title: wantTitle && out.title.trim() ? { text: out.title, source: data.title } : undefined,
          scenes: wanted.map((id) => ({ sceneId: id, text: got.get(id)!, source: data.scenes.find((s) => s.id === id)!.text })),
          overwriteEdits,
          model: message.model,
        });
      } catch (err) {
        const why =
          err instanceof Anthropic.AuthenticationError
            ? "The translation service key is missing or wrong (ANTHROPIC_API_KEY)."
            : err instanceof Anthropic.RateLimitError
              ? "The translation service is busy. Try again in a minute."
              : err instanceof Anthropic.APIError
                ? `The translation service failed (${err.status ?? "no status"}).`
                : err instanceof Error
                  ? err.message
                  : "Translation failed.";
        await ctx.runMutation(internal.translations.recordError, { storyId, language: target, error: why });
      }
    }
    return null;
  },
});
