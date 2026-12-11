// Asking for a story to be illustrated. The author of a published story asks one illustrator, or any
// illustrator, with an optional note. Illustrators have no accounts or email in the app, so every request
// goes to an admin first (Review), who passes it on to the artist outside the app ("sent") or doesn't
// ("declined"). While a request is waiting, the author can withdraw it. A story has at most one open
// request (waiting or sent); a declined or withdrawn one can be followed by a new request.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { publishedCount } from "./illustrators";
import { toCard } from "./storyCards";
import { requireAdmin, requireUser } from "./users";
import { getAuthUserId } from "@convex-dev/auth/server";

const MAX_MESSAGE = 1000;
// How many requests the review list shows at once.
const MAX_LISTED = 100;

const status = v.union(v.literal("waiting"), v.literal("sent"), v.literal("declined"), v.literal("withdrawn"));

async function openRequestFor(ctx: QueryCtx, storyId: Id<"stories">) {
  const all = await ctx.db
    .query("illustrationRequests")
    .withIndex("by_storyId", (q) => q.eq("storyId", storyId))
    .order("desc")
    .take(50);
  return all.find((r) => r.status === "waiting" || r.status === "sent") ?? null;
}

async function illustratorName(ctx: QueryCtx, id: Id<"illustrators"> | undefined) {
  if (!id) return null;
  const illustrator = await ctx.db.get(id);
  return illustrator ? { name: illustrator.name, slug: illustrator.slug } : null;
}

// The author's own published story, or an error that looks the same for someone else's story.
async function requireOwnPublishedStory(ctx: QueryCtx, storyId: Id<"stories">, userId: Id<"users">) {
  const story = await ctx.db.get(storyId);
  if (!story || story.authorId !== userId) throw new ConvexError("Story not found.");
  if (story.status !== "approved") throw new ConvexError("A story can be illustrated once it's published.");
  return story;
}

// Ask for a story to be illustrated: by one illustrator, or by anyone when `illustratorId` is left out.
export const create = mutation({
  args: {
    storyId: v.id("stories"),
    illustratorId: v.optional(v.id("illustrators")),
    message: v.optional(v.string()),
  },
  returns: v.id("illustrationRequests"),
  handler: async (ctx, { storyId, illustratorId, message }) => {
    const user = await requireUser(ctx);
    await requireOwnPublishedStory(ctx, storyId, user._id);
    if (await openRequestFor(ctx, storyId)) {
      throw new ConvexError("This story already has a request. Withdraw it first to send a new one.");
    }
    if (illustratorId) {
      // Only artists readers can find (with at least one published story) can be asked.
      const illustrator = await ctx.db.get(illustratorId);
      if (!illustrator || (await publishedCount(ctx, illustratorId, 1)) === 0) {
        throw new ConvexError("That illustrator can't be asked yet.");
      }
    }
    const note = message?.trim() || undefined;
    if (note && note.length > MAX_MESSAGE) throw new ConvexError(`The note is at most ${MAX_MESSAGE} characters.`);
    return await ctx.db.insert("illustrationRequests", {
      storyId,
      requesterId: user._id,
      illustratorId,
      message: note,
      status: "waiting",
    });
  },
});

// The author takes back a request that hasn't been passed on yet.
export const withdraw = mutation({
  args: { requestId: v.id("illustrationRequests") },
  returns: v.null(),
  handler: async (ctx, { requestId }) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(requestId);
    if (!request || request.requesterId !== user._id) throw new ConvexError("Request not found.");
    if (request.status !== "waiting") throw new ConvexError("This request has already been answered.");
    await ctx.db.patch(requestId, { status: "withdrawn", decidedAt: Date.now() });
    return null;
  },
});

const requestOut = v.object({
  _id: v.id("illustrationRequests"),
  _creationTime: v.number(),
  status,
  message: v.union(v.string(), v.null()),
  illustrator: v.union(v.object({ name: v.string(), slug: v.string() }), v.null()),
  decidedAt: v.union(v.number(), v.null()),
});

async function toOut(ctx: QueryCtx, r: Doc<"illustrationRequests">) {
  return {
    _id: r._id,
    _creationTime: r._creationTime,
    status: r.status,
    message: r.message ?? null,
    illustrator: await illustratorName(ctx, r.illustratorId),
    decidedAt: r.decidedAt ?? null,
  };
}

// For the story page: the latest request for the signed-in author's own published story, and whether a new
// one can be sent. null for anyone else (readers never see requests).
export const forStory = query({
  args: { storyId: v.id("stories") },
  returns: v.union(v.object({ latest: v.union(requestOut, v.null()), canAsk: v.boolean() }), v.null()),
  handler: async (ctx, { storyId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const story = await ctx.db.get(storyId);
    if (!story || story.authorId !== userId || story.status !== "approved") return null;
    const latest = await ctx.db
      .query("illustrationRequests")
      .withIndex("by_storyId", (q) => q.eq("storyId", storyId))
      .order("desc")
      .first();
    const open = latest && (latest.status === "waiting" || latest.status === "sent");
    return { latest: latest ? await toOut(ctx, latest) : null, canAsk: !open };
  },
});

// For an illustrator's profile: the signed-in author's published stories that can be offered to them
// (no open request yet). Empty for guests and for people without published stories.
export const askableStories = query({
  args: {},
  returns: v.array(v.object({ _id: v.id("stories"), title: v.string() })),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const mine = await ctx.db
      .query("stories")
      .withIndex("by_authorId", (q) => q.eq("authorId", userId))
      .take(200);
    const out = [];
    for (const story of mine) {
      if (story.status !== "approved") continue;
      if (await openRequestFor(ctx, story._id)) continue;
      out.push({ _id: story._id, title: story.title });
    }
    return out;
  },
});

// Review: requests waiting for an admin, oldest first.
export const waiting = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db
      .query("illustrationRequests")
      .withIndex("by_status", (q) => q.eq("status", "waiting"))
      .take(MAX_LISTED);
    const out = [];
    for (const r of rows) {
      const story = await ctx.db.get(r.storyId);
      if (!story) continue;
      const requester = await ctx.db.get(r.requesterId);
      out.push({
        ...(await toOut(ctx, r)),
        story: await toCard(ctx, story),
        // For the admin to reply to the author outside the app.
        requesterEmail: requester?.email ?? null,
      });
    }
    return out;
  },
});

// An admin passes a request on to the illustrator ("sent") or doesn't ("declined").
export const decide = mutation({
  args: { requestId: v.id("illustrationRequests"), status: v.union(v.literal("sent"), v.literal("declined")) },
  returns: v.null(),
  handler: async (ctx, { requestId, status }) => {
    await requireAdmin(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new ConvexError("Request not found.");
    if (request.status !== "waiting") throw new ConvexError("This request has already been answered.");
    await ctx.db.patch(requestId, { status, decidedAt: Date.now() });
    return null;
  },
});
