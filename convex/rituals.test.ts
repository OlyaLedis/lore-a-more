import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { publish, setupUsers } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

describe("closing ritual records", () => {
  test("records both answers, 'yes' and 'not this time'", async () => {
    const users = await setupUsers();
    const story = await publish(users);
    await users.t.mutation(api.rituals.record, { storyId: story, thirdApple: true });
    await users.t.mutation(api.rituals.record, { storyId: story, thirdApple: false });
    const rows = await users.t.run((ctx) => ctx.db.query("rituals").collect());
    expect(rows.map((r) => r.thirdApple).sort()).toEqual([false, true]);
  });

  test("hold no personal data: only the story, the answer, and the day", async () => {
    const users = await setupUsers();
    const story = await publish(users);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T17:45:30Z"));
    // Signed in or not, the record is the same.
    await users.reader.mutation(api.rituals.record, { storyId: story, thirdApple: true });
    await users.t.mutation(api.rituals.record, { storyId: story, thirdApple: false });
    const rows = await users.t.run((ctx) => ctx.db.query("rituals").collect());
    for (const row of rows) {
      const { _id, _creationTime, ...fields } = row;
      expect(_id).toBeDefined();
      expect(_creationTime).toBeDefined();
      expect(Object.keys(fields).sort()).toEqual(["day", "storyId", "thirdApple"]);
      expect(fields.day).toBe("2026-12-12");
    }
    // Nothing links a record to the reader who was signed in.
    const reader = await users.t.run((ctx) => ctx.db.query("users").filter((q) => q.eq(q.field("email"), "reader@example.com")).unique());
    expect(JSON.stringify(rows)).not.toContain(reader!._id);
  });

  test("only for published stories", async () => {
    const users = await setupUsers();
    const pending = await users.author.mutation(api.stories.submit, {
      title: "Not yet",
      scenes: [{ id: "s1", text: "Once.", illustrations: [] }],
      cover: { kind: "colors" },
      category: "legend",
      ageRange: "6+",
      themes: [],
      source: { kind: "retelling" },
    });
    await expect(users.t.mutation(api.rituals.record, { storyId: pending, thirdApple: true })).rejects.toThrow(
      "Story not found.",
    );
    await expect(users.t.mutation(api.rituals.record, { storyId: "nonsense", thirdApple: true })).rejects.toThrow(
      "Story not found.",
    );
  });

  test("admins see the share of 'yes' per story and overall; nobody else can", async () => {
    const users = await setupUsers();
    const a = await publish(users, { title: "A" });
    const b = await publish(users, { title: "B" });
    for (const thirdApple of [true, true, false, false]) await users.t.mutation(api.rituals.record, { storyId: a, thirdApple });
    await users.t.mutation(api.rituals.record, { storyId: b, thirdApple: true });

    const stats = await users.admin.query(api.rituals.shareOfYes, {});
    expect(stats.overall).toEqual({ rituals: 5, talked: 3, share: 0.6 });
    expect(stats.stories.map((s) => [s.title, s.rituals, s.share])).toEqual([
      ["A", 4, 0.5],
      ["B", 1, 1],
    ]);

    await expect(users.reader.query(api.rituals.shareOfYes, {})).rejects.toThrow();
    await expect(users.t.query(api.rituals.shareOfYes, {})).rejects.toThrow();
  });

  test("deleting a story deletes its records", async () => {
    const users = await setupUsers();
    const story = await publish(users);
    await users.t.mutation(api.rituals.record, { storyId: story, thirdApple: true });
    await users.author.mutation(api.stories.remove, { id: story });
    expect(await users.t.run((ctx) => ctx.db.query("rituals").collect())).toEqual([]);
  });
});
