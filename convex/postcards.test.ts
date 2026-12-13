import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { publish, setupUsers, type TestUsers } from "./test.setup";

async function upload(users: TestUsers, type: string) {
  return await users.t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["file"], { type }));
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(id, { contentType: type });
    return id;
  });
}

// A published story with one picture, and an approved recording of it by `reader`.
async function setup() {
  const users = await setupUsers();
  const picture = await upload(users, "image/png");
  const storyId = await publish(users, { scenes: [{ id: "s1", text: "Once upon a time.", illustrations: [{ storageId: picture, alt: "A mill" }] }] });
  await users.reader.mutation(api.recordings.saveClip, { storyId, sceneIndex: 0, audioFileId: await upload(users, "audio/webm"), durationSec: 9, trimStart: 0.5, trimEnd: 8 });
  const recordingId = (await users.reader.query(api.recordings.draftFor, { storyId }))!._id;
  await users.reader.mutation(api.recordings.submit, { recordingId, narratorName: "Olga", language: "en", visibility: "link", consentGiven: true, containsChildVoice: false });
  return { users, picture, storyId, recordingId };
}

const card = { message: "Greetings from the mill!", placeName: "Eppstein", visitDate: "2026-12-11", showMap: true };

describe("postcards", () => {
  test("only from your own approved recording, with the story's own picture", async () => {
    const { users, picture, recordingId } = await setup();
    expect(await users.reader.query(api.postcards.builder, { recordingId })).toBeNull();
    await users.admin.mutation(api.recordings.review, { id: recordingId, decision: "approved" });

    const builder = await users.reader.query(api.postcards.builder, { recordingId });
    expect(builder?.pictures.map((p) => p.storageId)).toEqual([picture]);
    expect(await users.stranger.query(api.postcards.builder, { recordingId })).toBeNull();
    expect(await users.reader.query(api.postcards.builder, { recordingId: "not-an-id" })).toBeNull();

    const other = await upload(users, "image/png");
    await expect(users.reader.mutation(api.postcards.save, { recordingId, illustrationId: other, ...card })).rejects.toThrow("one of the story's pictures");
    await expect(users.reader.mutation(api.postcards.save, { recordingId, illustrationId: picture, ...card, message: "x".repeat(301) })).rejects.toThrow("at most 300");
    const id = await users.reader.mutation(api.postcards.save, { recordingId, illustrationId: picture, ...card });

    // Print files: PNGs and a PDF only; saving again replaces the old ones.
    await expect(
      users.reader.mutation(api.postcards.attachFiles, { postcardId: id, front: await upload(users, "image/png"), back: await upload(users, "image/png"), pdf: await upload(users, "text/html") }),
    ).rejects.toThrow("couldn't be saved");
    const first = { front: await upload(users, "image/png"), back: await upload(users, "image/png"), pdf: await upload(users, "application/pdf") };
    await expect(users.stranger.mutation(api.postcards.attachFiles, { postcardId: id, ...first })).rejects.toThrow("Postcard not found");
    await users.reader.mutation(api.postcards.attachFiles, { postcardId: id, ...first });
    expect(await users.reader.mutation(api.postcards.save, { postcardId: id, recordingId, illustrationId: picture, ...card, message: "Changed" })).toBe(id);
    expect(await users.t.run((ctx) => ctx.storage.getUrl(first.pdf))).toBeNull();
    const saved = await users.t.run((ctx) => ctx.db.get(id));
    expect(saved?.message).toBe("Changed");
    expect(saved?.pdfFileId).toBeUndefined();
  });

  test("anyone signed in can make a postcard from a public recording; a link-only one stays the recorder's", async () => {
    const { users, picture, recordingId } = await setup();
    await users.admin.mutation(api.recordings.review, { id: recordingId, decision: "approved" });
    // Link-only (as recorded in setup): only the reader.
    expect(await users.stranger.query(api.postcards.builder, { recordingId })).toBeNull();
    await expect(users.stranger.mutation(api.postcards.save, { recordingId, illustrationId: picture, ...card })).rejects.toThrow("Recording not found");

    await users.t.run((ctx) => ctx.db.patch(recordingId, { visibility: "public" }));
    expect((await users.stranger.query(api.postcards.builder, { recordingId }))?.recording.narratorName).toBe("Olga");
    const id = await users.stranger.mutation(api.postcards.save, { recordingId, illustrationId: picture, ...card });
    // The postcard is the stranger's: the reader can't change it.
    const saved = await users.t.run((ctx) => ctx.db.get(id));
    expect(saved?.userId).not.toBe((await users.t.run((ctx) => ctx.db.get(recordingId)))?.userId);
    await expect(users.reader.mutation(api.postcards.save, { postcardId: id, recordingId, illustrationId: picture, ...card })).rejects.toThrow("Postcard not found");
    // Guests can't.
    expect(await users.t.query(api.postcards.builder, { recordingId })).toBeNull();
  });
});
