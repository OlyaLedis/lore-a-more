import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { publish, setupUsers, type TestUsers } from "./test.setup";

// A picture's animation (`video`): a short video played over the still picture (AnimatedIllustration).

async function upload(users: TestUsers, contentType: string) {
  return await users.t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["file"], { type: contentType }));
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(id, { contentType });
    return id;
  });
}

async function fileExists(users: TestUsers, id: Id<"_storage">) {
  return (await users.t.run((ctx) => ctx.db.system.get("_storage", id))) !== null;
}

describe("animated pictures", () => {
  test("a picture's video is shown with a link and deleted with the story", async () => {
    const users = await setupUsers();
    const still = await upload(users, "image/png");
    const video = await upload(users, "video/mp4");
    const id = await publish(users, {
      scenes: [{ id: "a", text: "The giant's shadow.", illustrations: [{ storageId: still, alt: "The town", video }] }],
    });

    const story = await users.t.query(api.stories.get, { id });
    const ill = story!.scenes[0].illustrations[0];
    expect(ill.video).toBe(video);
    expect(ill.videoUrl).toEqual(expect.any(String));
    expect(ill.url).toEqual(expect.any(String));

    await users.author.mutation(api.stories.remove, { id });
    expect(await fileExists(users, still)).toBe(false);
    expect(await fileExists(users, video)).toBe(false);
  });

  test("an animation must be a video", async () => {
    const users = await setupUsers();
    const still = await upload(users, "image/png");
    const notVideo = await upload(users, "image/png");
    await expect(
      publish(users, {
        scenes: [{ id: "a", text: "Text.", illustrations: [{ storageId: still, alt: "The town", video: notVideo }] }],
      }),
    ).rejects.toThrow(/isn't a video/);
  });
});
