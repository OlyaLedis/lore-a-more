import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isAudioType } from "./recordings";
import { readingScenes } from "./readingScenes";
import { baseStory, publish, setupUsers, type TestUsers } from "./test.setup";

// Stores a file like an upload, with the Content-Type real uploads record (convex-test doesn't).
async function upload(users: TestUsers, type = "audio/webm") {
  return await users.t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["sound"], { type }));
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(id, { contentType: type });
    return id;
  });
}

// A story of three scenes: an opening picture, then two scenes to read.
async function threeScenes(users: TestUsers) {
  const picture = await upload(users, "image/png");
  await users.t.run(async (ctx) => {
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(picture, { contentType: "image/png" });
  });
  return await publish(users, {
    scenes: [
      { id: "opening", text: "", illustrations: [{ storageId: picture, alt: "The mill" }] },
      { id: "s1", text: "Once upon a time.", illustrations: [] },
      { id: "s2", text: "The end.", illustrations: [] },
    ],
  });
}

const details = { narratorName: " Olga ", language: "ru" as const, visibility: "public" as "public" | "link", consentGiven: true, containsChildVoice: false };
type As = TestUsers["reader"];

async function clip(users: TestUsers, as: As, storyId: Id<"stories">, sceneIndex: number) {
  return await as.mutation(api.recordings.saveClip, { storyId, sceneIndex, audioFileId: await upload(users), durationSec: 10, trimStart: 1, trimEnd: 8.5 });
}

// Records every scene and sends it, returning the recording.
async function recordAndSend(users: TestUsers, as: As, storyId: Id<"stories">, extra: Partial<typeof details> = {}) {
  await clip(users, as, storyId, 1);
  const id = await clip(users, as, storyId, 2);
  await as.mutation(api.recordings.submit, { recordingId: id, ...details, ...extra });
  return id;
}

describe("recordings", () => {
  test("reading scenes: picture-only scenes are skipped, and lend their picture to the next", () => {
    expect(
      readingScenes([
        { text: "", illustrations: ["opening"] },
        { text: "One.", illustrations: [] },
        { text: "Two.", illustrations: ["two-a", "two-b"] },
        { text: "Three.", illustrations: [] },
      ]),
    ).toEqual([
      { sceneIndex: 1, text: "One.", picture: "opening" },
      { sceneIndex: 2, text: "Two.", picture: "two-a" },
      { sceneIndex: 3, text: "Three.", picture: "two-b" },
    ]);
  });

  test("scene by scene: a draft keeps its clips, a new take replaces the old one, and sending needs every scene", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    await expect(clip(users, users.reader, storyId, 0)).rejects.toThrow("isn't in the story");
    const first = await clip(users, users.reader, storyId, 1);
    const firstFile = (await users.t.run((ctx) => ctx.db.get(first)))!.sceneClips![0].audioFileId;
    const again = await clip(users, users.reader, storyId, 1);
    expect(again).toBe(first);
    expect(await users.t.run((ctx) => ctx.storage.getUrl(firstFile))).toBeNull();

    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "draft", scenesDone: 1, scenesTotal: 2, parts: null }]);
    expect((await users.reader.query(api.recordings.draftFor, { storyId }))?.clips).toHaveLength(1);
    await expect(users.reader.mutation(api.recordings.submit, { recordingId: first, ...details })).rejects.toThrow("record every scene");

    await clip(users, users.reader, storyId, 2);
    await users.reader.mutation(api.recordings.submit, { recordingId: first, ...details });
    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "pending", narratorName: "Olga", durationSec: 15 }]);
    // Drafts never reach the review queue; sent ones do.
    expect(await users.admin.query(api.recordings.queue, { status: "pending" })).toHaveLength(1);
  });

  test("pending until approved; public ones list on the story, link-only ones only open by link; parts follow the scenes", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const pub = await recordAndSend(users, users.reader, storyId);
    const link = await recordAndSend(users, users.stranger, storyId, { visibility: "link" });
    const [linkRow] = await users.stranger.query(api.recordings.mine, {});

    expect(await users.t.query(api.recordings.forStory, { storyId })).toEqual([]);
    expect((await users.t.query(api.recordings.listen, { shareSlug: linkRow.shareSlug })).recording).toBeNull();
    expect(linkRow.shareSlug).toMatch(/^[a-z2-9]{16}$/);

    await expect(users.reader.query(api.recordings.queue, { status: "pending" })).rejects.toThrow("Only admins");
    await expect(users.reader.mutation(api.recordings.review, { id: pub, decision: "approved" })).rejects.toThrow("Only admins");
    await users.admin.mutation(api.recordings.review, { id: pub, decision: "approved" });
    await users.admin.mutation(api.recordings.review, { id: link, decision: "approved" });

    const listed = await users.t.query(api.recordings.forStory, { storyId });
    expect(listed.map((r) => r._id)).toEqual([pub]);
    expect(listed[0].parts.map((p) => [p.sceneIndex, p.start, p.end])).toEqual([
      [1, 1, 8.5],
      [2, 1, 8.5],
    ]);
    const page = await users.t.query(api.recordings.listen, { shareSlug: linkRow.shareSlug.toUpperCase() });
    expect(page).toMatchObject({ recording: { narratorName: "Olga", linkOnly: true }, story: { title: "The mill" } });
    // The first scene to read shows the opening picture.
    expect(page.story?.scenes.map((s) => [s.sceneIndex, s.picture?.alt ?? null])).toEqual([
      [1, "The mill"],
      [2, "The mill"],
    ]);
  });

  test("an uploaded file is marked by scene before it can be sent", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const id = await users.reader.mutation(api.recordings.saveUpload, { storyId, audioFileId: await upload(users, "audio/mpeg"), durationSec: 90 });
    await expect(users.reader.mutation(api.recordings.submit, { recordingId: id, ...details })).rejects.toThrow("mark the scenes");
    await expect(users.reader.mutation(api.recordings.saveSceneMarks, { recordingId: id, sceneStarts: [0] })).rejects.toThrow("mark every scene");
    await expect(users.reader.mutation(api.recordings.saveSceneMarks, { recordingId: id, sceneStarts: [0, 0] })).rejects.toThrow("out of order");
    await users.reader.mutation(api.recordings.saveSceneMarks, { recordingId: id, sceneStarts: [0, 42.5] });
    await users.reader.mutation(api.recordings.submit, { recordingId: id, ...details });
    await users.admin.mutation(api.recordings.review, { id, decision: "approved" });
    const [voice] = await users.t.query(api.recordings.forStory, { storyId });
    expect(voice.parts.map((p) => [p.sceneIndex, p.start, p.end])).toEqual([
      [1, 0, 42.5],
      [2, 42.5, 90],
    ]);
  });

  test("recordings made in one piece, before scenes, still play (without following the text)", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const audio = await upload(users);
    const readerId = await users.t.run(async (ctx) => (await ctx.db.query("users").collect()).find((u) => u.email === "reader@example.com")!._id);
    await users.t.run((ctx) =>
      ctx.db.insert("recordings", {
        storyId, userId: readerId, narratorName: "Olga", language: "en", audioFileId: audio, durationSec: 60, visibility: "public",
        status: "approved", shareSlug: "oldoneoldoneoldo", consentGiven: true, containsChildVoice: false,
      }),
    );
    const [voice] = await users.t.query(api.recordings.forStory, { storyId });
    expect(voice.parts).toEqual([{ url: expect.any(String), start: 0, end: 60, sceneIndex: null }]);
  });

  test("rejecting needs a reason the sender sees; an admin can unpublish later", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const id = await recordAndSend(users, users.reader, storyId);
    await expect(users.admin.mutation(api.recordings.review, { id, decision: "rejected" })).rejects.toThrow("give a reason");
    await users.admin.mutation(api.recordings.review, { id, decision: "approved" });
    await users.admin.mutation(api.recordings.review, { id, decision: "rejected", reason: "Background noise" });
    expect(await users.t.query(api.recordings.forStory, { storyId })).toEqual([]);
    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "rejected", rejectionReason: "Background noise" }]);
  });

  test("deleting removes the audio; the link then says no longer available; a draft goes entirely", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const id = await recordAndSend(users, users.reader, storyId);
    await users.admin.mutation(api.recordings.review, { id, decision: "approved" });
    const [{ shareSlug }] = await users.reader.query(api.recordings.mine, {});
    const files = (await users.t.run((ctx) => ctx.db.get(id)))!.sceneClips!.map((c) => c.audioFileId);

    await expect(users.stranger.mutation(api.recordings.remove, { id })).rejects.toThrow("Recording not found");
    await users.reader.mutation(api.recordings.remove, { id });
    for (const f of files) expect(await users.t.run((ctx) => ctx.storage.getUrl(f))).toBeNull();
    expect(await users.t.query(api.recordings.listen, { shareSlug })).toMatchObject({ recording: null, story: { title: "The mill" } });
    expect(await users.t.query(api.recordings.listen, { shareSlug: "nothing-here" })).toEqual({ recording: null, story: null });

    const draft = await clip(users, users.reader, storyId, 1);
    await users.reader.mutation(api.recordings.remove, { id: draft });
    expect(await users.t.run((ctx) => ctx.db.get(draft))).toBeNull();
  });

  test("delete one take: its file goes, the scene is to do again, and an empty draft goes entirely", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const id = await clip(users, users.reader, storyId, 1);
    await clip(users, users.reader, storyId, 2);
    const [one, two] = (await users.t.run((ctx) => ctx.db.get(id)))!.sceneClips!;

    // Only the person's own draft.
    await expect(users.stranger.mutation(api.recordings.removeClip, { storyId, sceneIndex: 1 })).rejects.toThrow("already gone");
    await users.reader.mutation(api.recordings.removeClip, { storyId, sceneIndex: 1 });
    expect(await users.t.run((ctx) => ctx.storage.getUrl(one.audioFileId))).toBeNull();
    expect(await users.t.run((ctx) => ctx.storage.getUrl(two.audioFileId))).not.toBeNull();
    expect(await users.reader.query(api.recordings.mine, {})).toMatchObject([{ status: "draft", scenesDone: 1, durationSec: 7.5 }]);
    await expect(users.reader.mutation(api.recordings.removeClip, { storyId, sceneIndex: 1 })).rejects.toThrow("already gone");

    await users.reader.mutation(api.recordings.removeClip, { storyId, sceneIndex: 2 });
    expect(await users.t.run((ctx) => ctx.db.get(id))).toBeNull();
    expect(await users.reader.query(api.recordings.mine, {})).toEqual([]);
  });

  test("checks: signed in, published story, audio only, consent, child's voice, 10 new recordings a day", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    const pending = await users.author.mutation(api.stories.submit, { ...baseStory, title: "Not yet" });
    await expect(clip(users, users.t as unknown as As, storyId, 1)).rejects.toThrow("sign in");
    await expect(clip(users, users.reader, pending, 0)).rejects.toThrow("Story not found");
    await expect(
      users.reader.mutation(api.recordings.saveClip, { storyId, sceneIndex: 1, audioFileId: await upload(users, "image/png"), durationSec: 5, trimStart: 0, trimEnd: 5 }),
    ).rejects.toThrow("isn't a sound recording");
    await expect(
      users.reader.mutation(api.recordings.saveClip, { storyId, sceneIndex: 1, audioFileId: await upload(users), durationSec: 5, trimStart: 3, trimEnd: 3 }),
    ).rejects.toThrow("couldn't hear anything");
    await clip(users, users.reader, storyId, 1);
    const id = await clip(users, users.reader, storyId, 2);
    await expect(users.reader.mutation(api.recordings.submit, { recordingId: id, ...details, consentGiven: false })).rejects.toThrow("Please agree");
    await expect(users.reader.mutation(api.recordings.submit, { recordingId: id, ...details, containsChildVoice: true })).rejects.toThrow("parent");
    await expect(users.stranger.mutation(api.recordings.submit, { recordingId: id, ...details })).rejects.toThrow("Recording not found");
    await users.reader.mutation(api.recordings.submit, { recordingId: id, ...details, containsChildVoice: true, parentConsentGiven: true });

    for (let i = 1; i < 10; i++) await recordAndSend(users, users.reader, storyId);
    await expect(clip(users, users.reader, storyId, 1)).rejects.toThrow("at most 10");
  });

  test("deleting a story deletes its recordings and drafts", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    await recordAndSend(users, users.reader, storyId);
    await clip(users, users.stranger, storyId, 1);
    await users.author.mutation(api.stories.remove, { id: storyId });
    expect(await users.t.run((ctx) => ctx.db.query("recordings").collect())).toEqual([]);
  });

  test("audio types from every browser", () => {
    expect(["audio/webm;codecs=opus", "audio/mp4", "audio/x-m4a", "audio/mpeg", "audio/wav", "video/mp4", "video/webm"].every(isAudioType)).toBe(true);
    expect(["image/png", "video/quicktime", "", undefined].some(isAudioType)).toBe(false);
  });

  test("the story page shows only my own recordings waiting for review; admins get the number waiting", async () => {
    const users = await setupUsers();
    const storyId = await threeScenes(users);
    expect(await users.t.query(api.recordings.myPendingForStory, { storyId })).toEqual([]);
    expect(await users.t.query(api.recordings.pendingCount, {})).toBeNull();

    // A draft isn't waiting yet.
    await clip(users, users.reader, storyId, 1);
    expect(await users.reader.query(api.recordings.myPendingForStory, { storyId })).toEqual([]);
    const mine = await clip(users, users.reader, storyId, 2);
    await users.reader.mutation(api.recordings.submit, { recordingId: mine, ...details });
    await recordAndSend(users, users.stranger, storyId);

    expect(await users.reader.query(api.recordings.myPendingForStory, { storyId })).toMatchObject([{ _id: mine, narratorName: "Olga" }]);
    expect(await users.stranger.query(api.recordings.myPendingForStory, { storyId })).toHaveLength(1);
    expect(await users.author.query(api.recordings.myPendingForStory, { storyId })).toEqual([]);
    expect(await users.reader.query(api.recordings.pendingCount, {})).toBeNull();
    expect(await users.admin.query(api.recordings.pendingCount, {})).toBe(2);

    await users.admin.mutation(api.recordings.review, { id: mine, decision: "approved" });
    expect(await users.reader.query(api.recordings.myPendingForStory, { storyId })).toEqual([]);
    expect(await users.admin.query(api.recordings.pendingCount, {})).toBe(1);
  });
});
