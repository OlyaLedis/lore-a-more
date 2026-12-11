import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { baseStory, publish, setupUsers } from "./test.setup";

describe("illustration requests", () => {
  test("an author asks, an admin passes it on; readers never see requests", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    // An artist with a published story, so authors can ask them.
    const olga = await users.admin.mutation(api.illustrators.create, { name: "Olga", links: [] });
    const other = await publish(users, { title: "Drawn already" });
    await users.admin.mutation(api.illustrators.setForStory, { storyId: other, illustratorIds: [olga] });

    expect(await users.author.query(api.illustrationRequests.forStory, { storyId })).toEqual({ latest: null, canAsk: true });
    const id = await users.author.mutation(api.illustrationRequests.create, { storyId, illustratorId: olga, message: "  A dark forest, please. " });

    expect(await users.author.query(api.illustrationRequests.forStory, { storyId })).toMatchObject({
      latest: { status: "waiting", message: "A dark forest, please.", illustrator: { name: "Olga" } },
      canAsk: false,
    });
    expect(await users.reader.query(api.illustrationRequests.forStory, { storyId })).toBeNull();
    expect((await users.author.query(api.illustrationRequests.askableStories, {})).map((s) => s.title)).toEqual(["Drawn already"]);

    // One open request per story.
    await expect(users.author.mutation(api.illustrationRequests.create, { storyId })).rejects.toThrow("already has a request");

    // Only admins see and answer the queue.
    await expect(users.author.query(api.illustrationRequests.waiting, {})).rejects.toThrow("Only admins");
    await expect(users.author.mutation(api.illustrationRequests.decide, { requestId: id, status: "sent" })).rejects.toThrow("Only admins");
    expect(await users.admin.query(api.illustrationRequests.waiting, {})).toMatchObject([
      { story: { title: "The mill" }, requesterEmail: "author@example.com", illustrator: { name: "Olga" } },
    ]);
    await users.admin.mutation(api.illustrationRequests.decide, { requestId: id, status: "sent" });
    expect(await users.admin.query(api.illustrationRequests.waiting, {})).toEqual([]);
    // Once passed on, it can't be withdrawn.
    await expect(users.author.mutation(api.illustrationRequests.withdraw, { requestId: id })).rejects.toThrow("already been answered");
  });

  test("only the author, only published stories, only findable artists", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const pending = await users.author.mutation(api.stories.submit, { ...baseStory, title: "Not yet" });
    const unknown = await users.admin.mutation(api.illustrators.create, { name: "No stories yet", links: [] });

    await expect(users.reader.mutation(api.illustrationRequests.create, { storyId })).rejects.toThrow("Story not found");
    await expect(users.author.mutation(api.illustrationRequests.create, { storyId: pending })).rejects.toThrow("once it's published");
    await expect(users.author.mutation(api.illustrationRequests.create, { storyId, illustratorId: unknown })).rejects.toThrow("can't be asked");
  });

  test("withdrawing lets the author ask again; deleting the story removes its requests", async () => {
    const users = await setupUsers();
    const storyId = await publish(users);
    const id = await users.author.mutation(api.illustrationRequests.create, { storyId });
    await expect(users.reader.mutation(api.illustrationRequests.withdraw, { requestId: id })).rejects.toThrow("Request not found");
    await users.author.mutation(api.illustrationRequests.withdraw, { requestId: id });
    expect(await users.author.query(api.illustrationRequests.forStory, { storyId })).toMatchObject({ latest: { status: "withdrawn", illustrator: null }, canAsk: true });
    await users.author.mutation(api.illustrationRequests.create, { storyId });

    await users.author.mutation(api.stories.remove, { id: storyId });
    expect(await users.t.run((ctx) => ctx.db.query("illustrationRequests").collect())).toEqual([]);
  });
});
