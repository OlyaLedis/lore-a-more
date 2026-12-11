import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isAudioType } from "./recordings";
import { baseStory, publish, setupUsers, type TestUsers } from "./test.setup";

// Stores a file like an upload, with the Content-Type real uploads record (convex-test doesn't).
async function upload(users: TestUsers, type = "audio/webm") {
  return await users.t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["sound"], { type }));
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(id, { contentType: type });
    return id;
  });
}

const details = { durationSec: 125.4, narratorName: " Olga ", language: "ru" as const, visibility: "public" as const, consentGiven: true, containsChildVoice: false };

describe("recordings", () => {
  test("pending until approved; public ones list on the story, link-only ones only open by link", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const pub = await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details });
    const link = await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users, "audio/mp4"), ...details, visibility: "link" });
    const [linkRow] = (await users.reader.query(api.recordings.mine, {})).filter((r) => r._id === link);

    // Waiting: nowhere to be heard but in the sender's own list.
    expect(await users.stranger.query(api.recordings.forStory, { storyId })).toEqual([]);
    expect((await users.stranger.query(api.recordings.listen, { shareSlug: linkRow.shareSlug })).recording).toBeNull();
    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "pending" }, { status: "pending", narratorName: "Olga", durationSec: 125 }]);
    expect(linkRow.shareSlug).toMatch(/^[a-z2-9]{16}$/);

    // Only admins moderate.
    await expect(users.reader.query(api.recordings.queue, { status: "pending" })).rejects.toThrow("Only admins");
    await expect(users.reader.mutation(api.recordings.review, { id: pub, decision: "approved" })).rejects.toThrow("Only admins");
    expect(await users.admin.query(api.recordings.queue, { status: "pending" })).toHaveLength(2);
    await users.admin.mutation(api.recordings.review, { id: pub, decision: "approved" });
    await users.admin.mutation(api.recordings.review, { id: link, decision: "approved" });

    const listed = await users.stranger.query(api.recordings.forStory, { storyId });
    expect(listed.map((r) => r._id)).toEqual([pub]);
    // The link-only one opens by its link, for anyone, without signing in.
    const page = await users.t.query(api.recordings.listen, { shareSlug: linkRow.shareSlug.toUpperCase() });
    expect(page).toMatchObject({ recording: { narratorName: "Olga", linkOnly: true }, story: { title: "The mill" } });
  });

  test("rejecting needs a reason the sender sees; an admin can unpublish later", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const id = await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details });
    await expect(users.admin.mutation(api.recordings.review, { id, decision: "rejected" })).rejects.toThrow("give a reason");
    await users.admin.mutation(api.recordings.review, { id, decision: "approved" });
    expect(await users.t.query(api.recordings.forStory, { storyId })).toHaveLength(1);
    await users.admin.mutation(api.recordings.review, { id, decision: "rejected", reason: "Background noise" });
    expect(await users.t.query(api.recordings.forStory, { storyId })).toEqual([]);
    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "rejected", rejectionReason: "Background noise" }]);
  });

  test("deleting removes the audio; the link then says no longer available, with the story", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const audioFileId = await upload(users);
    const id = await users.reader.mutation(api.recordings.create, { storyId, audioFileId, ...details });
    await users.admin.mutation(api.recordings.review, { id, decision: "approved" });
    const [{ shareSlug }] = await users.reader.query(api.recordings.mine, {});

    await expect(users.stranger.mutation(api.recordings.remove, { id })).rejects.toThrow("Recording not found");
    await users.reader.mutation(api.recordings.remove, { id });
    expect(await users.t.run((ctx) => ctx.storage.getUrl(audioFileId))).toBeNull();
    expect(await users.t.query(api.recordings.listen, { shareSlug })).toMatchObject({ recording: null, story: { title: "The mill" } });
    expect(await users.reader.query(api.recordings.mine, {})).toEqual([]);
    expect(await users.t.query(api.recordings.listen, { shareSlug: "nothing-here" })).toEqual({ recording: null, story: null });
  });

  test("checks: signed in, published story, audio only, consent, child's voice, 10 a day", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const pending = await users.author.mutation(api.stories.submit, { ...baseStory, title: "Not yet" });
    await expect(users.t.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details })).rejects.toThrow("sign in");
    await expect(users.reader.mutation(api.recordings.create, { storyId: pending, audioFileId: await upload(users), ...details })).rejects.toThrow("Story not found");
    await expect(users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users, "image/png"), ...details })).rejects.toThrow("isn't a sound recording");
    await expect(users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details, consentGiven: false })).rejects.toThrow("Please agree");
    await expect(users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details, containsChildVoice: true })).rejects.toThrow("parent");
    await expect(users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details, durationSec: 21 * 60 })).rejects.toThrow("20 minutes");
    await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details, containsChildVoice: true, parentConsentGiven: true });

    for (let i = 1; i < 10; i++) await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details });
    await expect(users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details })).rejects.toThrow("at most 10");
  });

  test("deleting a story deletes its recordings", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    await users.reader.mutation(api.recordings.create, { storyId, audioFileId: await upload(users), ...details });
    await users.author.mutation(api.stories.remove, { id: storyId });
    expect(await users.t.run((ctx) => ctx.db.query("recordings").collect())).toEqual([]);
  });

  test("audio types from every browser", () => {
    expect(["audio/webm;codecs=opus", "audio/mp4", "audio/x-m4a", "audio/mpeg", "audio/wav", "video/mp4", "video/webm"].every(isAudioType)).toBe(true);
    expect(["image/png", "video/quicktime", "", undefined].some(isAudioType)).toBe(false);
  });
});
