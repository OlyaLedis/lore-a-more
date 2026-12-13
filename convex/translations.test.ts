import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { baseStory, publish, setupUsers } from "./test.setup";

const twoScenes = {
  scenes: [
    { id: "s1", text: "Once upon a time.", illustrations: [] },
    { id: "s2", text: "The end.", illustrations: [] },
  ],
};

const ru = { language: "ru" as const, title: " Жили-были ", scenes: [{ sceneId: "s2", text: "Конец." }, { sceneId: "s1", text: "Жили-были.\n\n{{flag-shots}}" }] };
const en = { language: "en" as const, title: "Once", scenes: [{ sceneId: "s1", text: "Once upon a time, again." }, { sceneId: "s2", text: "The end." }] };

describe("story languages from files", () => {
  test("loads the versions in the story's scene order; readers get them; loading again replaces them", async () => {
    const users = await setupUsers();
    const id = await publish(users, twoScenes);
    const { code } = (await users.t.run((ctx) => ctx.db.get(id)))!;
    expect(await users.t.query(api.translations.forReader, { storyId: id })).toEqual([]);

    await users.t.mutation(internal.translations.importStory, { code: code!.toLowerCase(), original: "ru", versions: [ru, en] });
    expect(await users.t.query(api.translations.forReader, { storyId: id })).toEqual([
      { language: "en", isOriginal: false, title: "Once", scenes: en.scenes },
      { language: "ru", isOriginal: true, title: "Жили-были", scenes: [{ sceneId: "s1", text: "Жили-были.\n\n{{flag-shots}}" }, { sceneId: "s2", text: "Конец." }] },
    ]);

    // en.md removed: its version goes.
    await users.t.mutation(internal.translations.importStory, { code: code!, original: "ru", versions: [ru] });
    expect((await users.t.query(api.translations.forReader, { storyId: id })).map((v) => v.language)).toEqual(["ru"]);
  });

  test("every version has every scene with text and nothing else", async () => {
    const users = await setupUsers();
    const id = await publish(users, twoScenes);
    const { code } = (await users.t.run((ctx) => ctx.db.get(id)))!;
    const load = (versions: (typeof ru | typeof en)[], original: "ru" | "de" | "en" = "ru") =>
      users.t.mutation(internal.translations.importStory, { code: code!, original, versions });

    await expect(load([{ ...ru, scenes: [ru.scenes[1]] }])).rejects.toThrow("scene s2 is missing");
    await expect(load([{ ...ru, scenes: [...ru.scenes, { sceneId: "s9", text: "?" }] }])).rejects.toThrow("no scene s9");
    await expect(load([{ ...ru, title: " " }])).rejects.toThrow("needs a title");
    await expect(load([{ ...ru, scenes: [ru.scenes[0], { sceneId: "s1", text: " " }] }])).rejects.toThrow("is empty");
    await expect(load([ru, ru])).rejects.toThrow("given twice");
    // The original needs its file, unless it's the language the story is written in.
    await expect(load([en], "de")).rejects.toThrow("the original (de) has no file");
    await load([ru], "en");
    await expect(users.t.mutation(internal.translations.importStory, { code: "SP-NOPE00", original: "ru", versions: [ru] })).rejects.toThrow("no story");
    // Nothing half-loaded after an error.
    expect((await users.t.query(api.translations.forReader, { storyId: id })).map((v) => v.language)).toEqual(["ru"]);
  });

  test("unpublished stories show none; deleting a story deletes its versions", async () => {
    const users = await setupUsers();
    const pending = await users.author.mutation(api.stories.submit, { ...baseStory, ...twoScenes });
    const { code } = (await users.t.run((ctx) => ctx.db.get(pending)))!;
    await users.t.mutation(internal.translations.importStory, { code: code!, original: "ru", versions: [ru] });
    expect(await users.t.query(api.translations.forReader, { storyId: pending })).toEqual([]);

    await users.author.mutation(api.stories.remove, { id: pending });
    expect(await users.t.run((ctx) => ctx.db.query("storyTranslations").take(10))).toEqual([]);
  });

  test("insert markers stay out of the story's searchable text and the scenes read aloud", async () => {
    const users = await setupUsers();
    const id = await publish(users, {
      scenes: [{ id: "s1", text: "Tap it.\n\n{{flag-shots}}\n\nThe end.", illustrations: [] }],
    });
    const story = (await users.t.run((ctx) => ctx.db.get(id)))!;
    expect(story.body).toBe("Tap it.\n\nThe end.");
  });
});
