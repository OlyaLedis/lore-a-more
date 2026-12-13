// The closing ritual's one measure: "Three apples fell from heaven: one for the teller, one for the
// listener and one for the one who heeds the teller." The third apple means the child asked a question
// or talked about the story (a story-based dialogue). Families keep their basket on their own phone
// (src/basket.ts); the app only learns, anonymously, how often the third apple falls.
//
// Each record is { storyId, thirdApple, day } and nothing else: `record` never reads who is signed in,
// and takes no name, device, or place. "Not this time" is recorded too, as the denominator. The phone
// sends at most one record per story per day (src/ritual.ts).
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./users";

// Today in UTC, as "2026-12-12": the day only, never the time.
export function dayOf(now: number) {
  return new Date(now).toISOString().slice(0, 10);
}

export const record = mutation({
  args: { storyId: v.string(), thirdApple: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { storyId, thirdApple }) => {
    const id = ctx.db.normalizeId("stories", storyId);
    const story = id && (await ctx.db.get("stories", id));
    if (!story || story.status !== "approved") throw new ConvexError("Story not found.");
    await ctx.db.insert("rituals", { storyId: story._id, thirdApple, day: dayOf(Date.now()) });
    return null;
  },
});

const share = v.object({ rituals: v.number(), talked: v.number(), share: v.number() });

// For admins: of the finished rituals, the share where the third apple fell ("Yes, we talked"), for
// each story and overall. Stories are listed most rituals first.
export const shareOfYes = query({
  args: {},
  returns: v.object({
    overall: share,
    stories: v.array(
      v.object({ storyId: v.id("stories"), title: v.string(), code: v.optional(v.string()), ...share.fields }),
    ),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("rituals").take(50_000);
    const byStory = new Map<Id<"stories">, { storyId: Id<"stories">; rituals: number; talked: number }>();
    for (const row of rows) {
      const entry = byStory.get(row.storyId) ?? { storyId: row.storyId, rituals: 0, talked: 0 };
      entry.rituals++;
      if (row.thirdApple) entry.talked++;
      byStory.set(row.storyId, entry);
    }
    const ratio = (talked: number, rituals: number) => (rituals ? talked / rituals : 0);
    const stories = [];
    for (const entry of byStory.values()) {
      const story = await ctx.db.get("stories", entry.storyId);
      if (!story) continue;
      stories.push({ ...entry, title: story.title, code: story.code, share: ratio(entry.talked, entry.rituals) });
    }
    stories.sort((a, b) => b.rituals - a.rituals || a.title.localeCompare(b.title));
    const talked = rows.filter((r) => r.thirdApple).length;
    return { overall: { rituals: rows.length, talked, share: ratio(talked, rows.length) }, stories };
  },
});
