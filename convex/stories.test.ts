import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { baseStory, oneScene, setupUsers } from "./test.setup";

const story = {
  title: "The mill",
  scenes: oneScene("Once upon a time."),
  cover: { kind: "colors" as const },
  category: "wonder_tale" as const,
  ageRange: "6+" as const,
  themes: [],
  source: { kind: "retelling" as const },
};
const edited = {
  ...story,
  title: "The old mill",
  scenes: oneScene("Once upon a time, by the river."),
  ageRange: "8+" as const,
  themes: ["mountains" as const],
  location: { lat: 49.84, lng: 24.03, place: "Lviv, Ukraine", precision: "area" as const },
};
const page = { paginationOpts: { numItems: 10, cursor: null } };

const setup = setupUsers;

async function publishedStory() {
  const ctx = await setup();
  const id = await ctx.author.mutation(api.stories.submit, story);
  await ctx.admin.mutation(api.stories.review, { id, decision: "approved" });
  return { ...ctx, id };
}

async function pendingRevisionIds(admin: Awaited<ReturnType<typeof setup>>["admin"]) {
  const { page: revisions } = await admin.query(api.stories.pendingRevisions, page);
  return revisions.map((r) => r._id);
}

async function revisionCount(t: Awaited<ReturnType<typeof setup>>["t"], storyId: Id<"stories">) {
  return await t.run(
    async (ctx) =>
      (
        await ctx.db
          .query("storyRevisions")
          .withIndex("by_storyId", (q) => q.eq("storyId", storyId))
          .collect()
      ).length,
  );
}

describe("ownership", () => {
  test("only the author or an admin can edit a story; an admin's edit goes live at once and keeps the author", async () => {
    const { t, id, stranger, admin } = await publishedStory();
    await expect(stranger.mutation(api.stories.update, { id, ...edited })).rejects.toThrow("Story not found.");
    await expect(t.mutation(api.stories.update, { id, ...edited })).rejects.toThrow("sign in");
    expect(await revisionCount(t, id)).toBe(0);
    expect((await t.query(api.stories.get, { id }))?.title).toBe(story.title);

    const before = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(await admin.mutation(api.stories.update, { id, ...edited })).toBe("published");
    expect(await revisionCount(t, id)).toBe(0);
    const after = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(after).toMatchObject({ title: edited.title, status: "approved", authorId: before.authorId, code: before.code });
    expect(after.editedAt).toBeTypeOf("number");
  });

  test("only the author can delete a story", async () => {
    const { t, id, stranger, admin } = await publishedStory();
    await expect(stranger.mutation(api.stories.remove, { id })).rejects.toThrow("Story not found.");
    await expect(admin.mutation(api.stories.remove, { id })).rejects.toThrow("Story not found.");
    await expect(t.mutation(api.stories.remove, { id })).rejects.toThrow("sign in");
    expect(await t.query(api.stories.get, { id })).not.toBeNull();
  });

  test("only the author (with their pending edits) or an admin (the published version) can load a story for editing", async () => {
    const { t, id, author, stranger, admin } = await publishedStory();
    expect(await author.mutation(api.stories.update, { id, ...edited })).toBe("review");
    expect(await stranger.query(api.stories.editable, { id })).toBeNull();
    expect(await admin.query(api.stories.editable, { id })).toMatchObject({ title: story.title, asAdmin: true, importId: null, translated: false });
    expect(await t.query(api.stories.editable, { id })).toBeNull();
    expect(await author.query(api.stories.editable, { id: "not-an-id" })).toBeNull();
    expect(await author.query(api.stories.editable, { id })).toMatchObject({
      ...edited,
      status: "approved",
      revisionStatus: "pending",
    });
  });

  test("only admins can review edits", async () => {
    const { id, author } = await publishedStory();
    await author.mutation(api.stories.update, { id, ...edited });
    const revisionId = await author.run(async (ctx) => (await ctx.db.query("storyRevisions").first())!._id);
    await expect(author.mutation(api.stories.reviewRevision, { id: revisionId, decision: "approved" })).rejects.toThrow(
      "Only admins",
    );
    await expect(author.query(api.stories.pendingRevisions, page)).rejects.toThrow("Only admins");
  });
});

describe("approval lifecycle", () => {
  test("a new story stays hidden until approved", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, story);
    expect((await t.query(api.stories.list, page)).page).toHaveLength(0);
    expect(await t.query(api.stories.get, { id })).toBeNull();

    await admin.mutation(api.stories.review, { id, decision: "approved" });
    expect((await t.query(api.stories.list, page)).page.map((s) => s._id)).toEqual([id]);
  });

  test("editing a published story keeps the published version public until the edit is approved", async () => {
    const { t, id, author, admin } = await publishedStory();
    await author.mutation(api.stories.update, { id, ...edited });

    // Readers still see the original.
    const published = await t.query(api.stories.get, { id });
    expect(published).toMatchObject({ ...story, status: "approved" });
    expect(published?.location).toBeUndefined();
    expect((await t.query(api.stories.list, page)).page[0].title).toBe(story.title);
    expect(await t.query(api.stories.mapped, {})).toEqual([]);

    // The author sees the edit is pending; the moderator sees it in the queue.
    const [mine] = (await author.query(api.stories.mine, page)).page;
    expect(mine).toMatchObject({ status: "approved", revisionStatus: "pending" });
    const [queued] = (await admin.query(api.stories.pendingRevisions, page)).page;
    expect(queued).toMatchObject({ storyId: id, title: edited.title, publishedTitle: story.title });

    await admin.mutation(api.stories.reviewRevision, { id: queued._id, decision: "approved" });

    const updated = await t.query(api.stories.get, { id });
    expect(updated).toMatchObject({ ...edited, status: "approved" });
    expect(updated?.editedAt).toBeTypeOf("number");
    expect((await t.query(api.stories.mapped, {})).map((s) => s._id)).toEqual([id]);
    expect(await revisionCount(t, id)).toBe(0);
    expect((await author.query(api.stories.mine, page)).page[0].revisionStatus).toBeNull();
  });

  test("editing again replaces the pending edit instead of adding a second one", async () => {
    const { t, id, author, admin } = await publishedStory();
    await author.mutation(api.stories.update, { id, ...edited });
    await author.mutation(api.stories.update, { id, ...edited, title: "Third try" });

    expect(await revisionCount(t, id)).toBe(1);
    const queued = (await admin.query(api.stories.pendingRevisions, page)).page;
    expect(queued.map((r) => r.title)).toEqual(["Third try"]);
  });

  test("a rejected edit leaves the published version and shows the author it was rejected", async () => {
    const { t, id, author, admin } = await publishedStory();
    await author.mutation(api.stories.update, { id, ...edited });
    const [revisionId] = await pendingRevisionIds(admin);
    await admin.mutation(api.stories.reviewRevision, { id: revisionId, decision: "rejected" });

    expect(await t.query(api.stories.get, { id })).toMatchObject({ ...story, status: "approved" });
    expect((await author.query(api.stories.mine, page)).page[0].revisionStatus).toBe("rejected");
    expect(await pendingRevisionIds(admin)).toEqual([]);
    // The edit form starts from the rejected edit, so the author can fix it.
    expect((await author.query(api.stories.editable, { id }))?.title).toBe(edited.title);
    await expect(admin.mutation(api.stories.reviewRevision, { id: revisionId, decision: "approved" })).rejects.toThrow(
      "already reviewed",
    );

    // Resubmitting puts it back in the queue.
    await author.mutation(api.stories.update, { id, ...edited, title: "Fixed" });
    expect((await author.query(api.stories.mine, page)).page[0].revisionStatus).toBe("pending");
    expect(await pendingRevisionIds(admin)).toHaveLength(1);
    expect(await revisionCount(t, id)).toBe(1);
  });

  test("editing a never-published story changes it directly and sends it back for review", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, story);
    await admin.mutation(api.stories.review, { id, decision: "rejected" });

    await author.mutation(api.stories.update, { id, ...edited });

    expect(await author.query(api.stories.get, { id })).toMatchObject({ ...edited, status: "pending" });
    expect(await revisionCount(t, id)).toBe(0);
    expect((await admin.query(api.stories.pending, page)).page.map((s) => s._id)).toEqual([id]);
  });

  test("an edit can remove the location", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, { ...story, location: edited.location });
    await admin.mutation(api.stories.review, { id, decision: "approved" });
    await author.mutation(api.stories.update, { id, ...story });
    const [revisionId] = await pendingRevisionIds(admin);
    await admin.mutation(api.stories.reviewRevision, { id: revisionId, decision: "approved" });
    expect((await t.query(api.stories.get, { id }))?.location).toBeUndefined();
  });

  test("edits are validated like new stories", async () => {
    const { id, author } = await publishedStory();
    await expect(author.mutation(api.stories.update, { id, ...edited, title: "  " })).rejects.toThrow(
      "Title is required.",
    );
    await expect(
      author.mutation(api.stories.update, { id, ...edited, location: { ...edited.location, lat: 120 } }),
    ).rejects.toThrow("isn't valid");
  });

  test("deleting a story removes it and its pending edit everywhere", async () => {
    const { t, id, author, admin } = await publishedStory();
    await author.mutation(api.stories.update, { id, ...edited });
    const [revisionId] = await pendingRevisionIds(admin);

    await author.mutation(api.stories.remove, { id });

    expect(await t.query(api.stories.get, { id })).toBeNull();
    expect((await t.query(api.stories.list, page)).page).toEqual([]);
    expect((await author.query(api.stories.mine, page)).page).toEqual([]);
    expect(await pendingRevisionIds(admin)).toEqual([]);
    expect(await revisionCount(t, id)).toBe(0);
    // A moderator who still has the edit open gets a clear error.
    await expect(admin.mutation(api.stories.reviewRevision, { id: revisionId, decision: "approved" })).rejects.toThrow(
      "withdrawn",
    );
  });
});

describe("locations chosen on the map", () => {
  // Su Sterru isn't in MapTiler's index, so the author places the pin and names it.
  const suSterru = { lat: 40.0779, lng: 9.6697, place: "Su Sterru, Golgo Plateau", precision: "exact" as const };

  test("a custom name and hand-placed pin survive submission, approval, and publication", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, { ...story, location: suSterru });

    expect((await admin.query(api.stories.pending, page)).page[0].location).toEqual(suSterru);
    await admin.mutation(api.stories.review, { id, decision: "approved" });

    expect((await t.query(api.stories.get, { id }))?.location).toEqual(suSterru);
    const [pin] = await t.query(api.stories.mapped, {});
    expect(pin.location).toEqual(suSterru);
  });

  test("editing the name, pin, and precision goes through re-approval and is then published", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, { ...story, location: suSterru });
    await admin.mutation(api.stories.review, { id, decision: "approved" });

    const plateau = { lat: 40.08, lng: 9.665, place: "Golgo Plateau, Baunei", precision: "area" as const };
    await author.mutation(api.stories.update, { id, ...story, location: plateau });

    // The edit form shows the new location; readers keep the published one until approval.
    expect((await author.query(api.stories.editable, { id }))?.location).toEqual(plateau);
    expect((await t.query(api.stories.get, { id }))?.location).toEqual(suSterru);

    const [revision] = (await admin.query(api.stories.pendingRevisions, page)).page;
    expect(revision.location).toEqual(plateau);
    await admin.mutation(api.stories.reviewRevision, { id: revision._id, decision: "approved" });
    expect((await t.query(api.stories.get, { id }))?.location).toEqual(plateau);
  });

  test("a pin without a name is kept, and blank names are dropped", async () => {
    const { t, author, admin } = await setup();
    const id = await author.mutation(api.stories.submit, {
      ...story,
      location: { lat: 40.0779, lng: 9.6697, place: "   ", precision: "uncertain" },
    });
    await admin.mutation(api.stories.review, { id, decision: "approved" });
    expect((await t.query(api.stories.get, { id }))?.location).toEqual({
      lat: 40.0779,
      lng: 9.6697,
      precision: "uncertain",
    });
  });
});

describe("story codes", () => {
  test("every new story gets a permanent code that opens it, and edits keep it", async () => {
    const { t, author, admin, id } = await publishedStory();
    const code = (await t.query(api.stories.get, { id }))!.code!;
    expect(code).toMatch(/^SP-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);

    // By code, in any letter case, and by the old database id.
    expect((await t.query(api.stories.get, { id: code }))?._id).toBe(id);
    expect((await t.query(api.stories.get, { id: code.toLowerCase() }))?._id).toBe(id);
    expect(await t.query(api.stories.get, { id: "SP-222222" })).toBeNull();

    await author.mutation(api.stories.update, { id, ...edited });
    const [revision] = await pendingRevisionIds(admin);
    await admin.mutation(api.stories.reviewRevision, { id: revision, decision: "approved" });
    expect((await t.query(api.stories.get, { id: code }))?.title).toBe("The old mill");
  });

  test("two stories never share a code", async () => {
    const { t, author } = await setup();
    const ids = await Promise.all([1, 2, 3].map(() => author.mutation(api.stories.submit, story)));
    const codes = await t.run(async (ctx) => Promise.all(ids.map(async (id) => (await ctx.db.get(id))!.code)));
    expect(new Set(codes).size).toBe(3);
  });
});

describe("source links", () => {
  test("a web link to the source is kept; other kinds of links are refused", async () => {
    const { t, author } = await setup();
    const id = await author.mutation(api.stories.submit, {
      ...story,
      source: { kind: "reference", detail: "Grimm, Deutsche Sagen", url: " https://de.wikisource.org/wiki/Erbauung_Frankfurts " },
    });
    expect((await t.run((ctx) => ctx.db.get(id)))?.source?.url).toBe("https://de.wikisource.org/wiki/Erbauung_Frankfurts");

    await expect(
      author.mutation(api.stories.submit, {
        ...story,
        source: { kind: "reference", detail: "x", url: "javascript:alert(1)" },
      }),
    ).rejects.toThrow("web address");
  });
});

describe("Look for", () => {
  test("is saved trimmed, shown with the story, and can be cleared", async () => {
    const users = await setupUsers();
    const id = await users.author.mutation(api.stories.submit, { ...baseStory, lookFor: "  Look for the dent in the rock.  " });
    expect((await users.author.query(api.stories.get, { id }))?.lookFor).toBe("Look for the dent in the rock.");
    await users.author.mutation(api.stories.update, { id, ...baseStory });
    expect((await users.author.query(api.stories.get, { id }))?.lookFor).toBeUndefined();
    await expect(
      users.author.mutation(api.stories.submit, { ...baseStory, lookFor: "x".repeat(201) }),
    ).rejects.toThrow("Look for");
  });
});
