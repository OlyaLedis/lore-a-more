import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { systemPrompt, userMessage } from "./translate";
import { publish, setupUsers, type TestUsers } from "./test.setup";
import type { Id } from "./_generated/dataModel";

const scenes = [
  { id: "s1", text: "Once upon a time there was a giant.", illustrations: [] },
  { id: "s2", text: "Eppo caught him in a net.", illustrations: [] },
];

async function story(users: TestUsers) {
  return await publish(users, { title: "The Giant", scenes });
}

// What the model would store, without calling it.
async function translated(users: TestUsers, storyId: Id<"stories">, ids = ["s1", "s2"], overwriteEdits = false) {
  await users.t.mutation(internal.translations.saveTranslated, {
    storyId,
    language: "de",
    title: { text: "Der Riese", source: "The Giant" },
    scenes: ids.map((id) => ({ sceneId: id, text: `DE ${id}`, source: scenes.find((s) => s.id === id)!.text })),
    overwriteEdits,
    model: "test-model",
  });
}

describe("translations", () => {
  test("readers get the stored text, marked automatic until reviewed", async () => {
    const users = await setupUsers();
    const storyId = await story(users);
    expect(await users.t.query(api.translations.available, { storyId })).toEqual([{ language: "en", status: "original" }]);
    await translated(users, storyId);
    expect(await users.t.query(api.translations.available, { storyId })).toEqual([
      { language: "en", status: "original" },
      { language: "de", status: "auto" },
    ]);
    expect(await users.t.query(api.translations.forReader, { storyId, language: "de" })).toMatchObject({
      status: "auto",
      title: "Der Riese",
      scenes: [{ sceneId: "s1", text: "DE s1" }, { sceneId: "s2", text: "DE s2" }],
    });
    expect(await users.t.query(api.translations.forReader, { storyId, language: "en" })).toBeNull();

    await expect(users.reader.mutation(api.translations.markReviewed, { storyId, language: "de" })).rejects.toThrow("Only admins");
    await users.admin.mutation(api.translations.markReviewed, { storyId, language: "de" });
    expect((await users.t.query(api.translations.forReader, { storyId, language: "de" }))?.status).toBe("reviewed");
  });

  test("a change to the original marks scenes out of date instead of replacing them", async () => {
    const users = await setupUsers();
    const storyId = await story(users);
    await translated(users, storyId);
    await users.admin.mutation(api.translations.markReviewed, { storyId, language: "de" });

    // The author edits the published story; the admin approves the edit.
    await users.author.mutation(api.stories.update, {
      id: storyId,
      title: "The Giant",
      scenes: [scenes[0], { ...scenes[1], text: "Eppo caught him in an iron net." }],
      cover: { kind: "colors" },
      category: "wonder_tale",
      ageRange: "6+",
      themes: [],
      source: { kind: "retelling" },
    });
    const [revision] = (await users.admin.query(api.stories.pendingRevisions, { paginationOpts: { numItems: 5, cursor: null } })).page;
    await users.admin.mutation(api.stories.reviewRevision, { id: revision._id, decision: "approved" });

    const editor = await users.admin.query(api.translations.editor, { storyId, language: "de" });
    expect(editor?.translation).toMatchObject({ status: "reviewed", needsUpdate: true });
    expect(editor?.scenes.map((s) => [s.sceneId, s.text, s.stale])).toEqual([
      ["s1", "DE s1", false],
      ["s2", "DE s2", true],
    ]);
    expect(editor?.scenes[1].previousOriginal).toBe("Eppo caught him in a net.");
    // Reviewed means the current original: not until the changed scene is updated.
    await expect(users.admin.mutation(api.translations.markReviewed, { storyId, language: "de" })).rejects.toThrow("Update them first");
    await users.admin.mutation(api.translations.editScene, { storyId, language: "de", sceneId: "s2", text: "Eppo fing ihn in einem eisernen Netz." });
    await users.admin.mutation(api.translations.markReviewed, { storyId, language: "de" });
  });

  test("hand-edited scenes survive re-translation unless the admin confirms", async () => {
    const users = await setupUsers();
    const storyId = await story(users);
    await translated(users, storyId);
    await users.admin.mutation(api.translations.editScene, { storyId, language: "de", sceneId: "s1", text: "Es war einmal ein Riese." });
    await translated(users, storyId);
    const kept = await users.admin.query(api.translations.editor, { storyId, language: "de" });
    expect(kept?.scenes[0]).toMatchObject({ text: "Es war einmal ein Riese.", edited: true });
    await translated(users, storyId, ["s1"], true);
    const replaced = await users.admin.query(api.translations.editor, { storyId, language: "de" });
    expect(replaced?.scenes[0]).toMatchObject({ text: "DE s1", edited: false });
  });

  test("glossary: admins only, one entry per name, all three languages", async () => {
    const users = await setupUsers();
    const entry = { kind: "person" as const, en: "Eppo", de: "Eppo", ru: "Эппо" };
    await expect(users.reader.mutation(api.translations.saveGlossaryEntry, entry)).rejects.toThrow("Only admins");
    await users.admin.mutation(api.translations.saveGlossaryEntry, entry);
    await expect(users.admin.mutation(api.translations.saveGlossaryEntry, { ...entry, en: " eppo " })).rejects.toThrow("already in the glossary");
    await expect(users.admin.mutation(api.translations.saveGlossaryEntry, { ...entry, en: "Mannstein", ru: "" })).rejects.toThrow("all three");
  });

  test("the brief and the message the model gets", () => {
    expect(systemPrompt("ru")).toContain("natural, warm, simple Russian");
    const message = userMessage({
      original: "en",
      target: "ru",
      title: "The Giant",
      scenes: [{ id: "s1", text: "Eppo came." }],
      wanted: ["s1"],
      wantTitle: true,
      glossary: [{ kind: "person", en: "Eppo", de: "Eppo", ru: "Эппо", note: null }],
    });
    expect(message).toContain("- Eppo (person) → Эппо");
    expect(message).toContain('<scene id="s1">');
    expect(message).toContain("Translate the title and these scenes: s1.");
  });

  test("deleting a story deletes its translations", async () => {
    const users = await setupUsers();
    const storyId = await story(users);
    await translated(users, storyId);
    await users.author.mutation(api.stories.remove, { id: storyId });
    expect(await users.t.run((ctx) => ctx.db.query("storyTranslations").collect())).toEqual([]);
  });
});
