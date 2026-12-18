import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { oneScene, setupUsers } from "./test.setup";

// convex-test doesn't record a stored file's type, so set it as an upload would.
async function storeImage(t: Awaited<ReturnType<typeof setupUsers>>["t"]) {
  return await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["picture"], { type: "image/png" }));
    await (ctx.db.patch as (id: Id<"_storage">, value: { contentType: string }) => Promise<void>)(id, { contentType: "image/png" });
    return id;
  });
}

const legend = (title: string) => ({
  importId: "legend-1",
  story: {
    title,
    scenes: oneScene("A giant was thrown from the rock where the castle now stands."),
    cover: { kind: "colors" as const },
    location: { lat: 50.14, lng: 8.39, place: "Burg Eppstein, Germany", precision: "exact" as const },
    category: "legend" as const,
    ageRange: "8+" as const,
    themes: ["giants" as const, "castles" as const],
    source: { kind: "reference" as const, detail: "Bechstein, Die Eppsteiner, 1853", url: "http://www.zeno.org/nid/20004535227" },
  },
});

test("imported legends are published with a code; importing again updates them and keeps the code", async () => {
  const { t } = await setupUsers();
  expect(await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant")] })).toEqual({ added: 1, updated: 0 });
  const [first] = await t.query(api.discover.search, { text: "Giant" });
  const story = await t.query(api.stories.get, { id: first.code! });
  expect(story).toMatchObject({ status: "approved", author: "Lore-a-More", title: "The Giant" });

  expect(await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant of Eppstein")] })).toEqual({ added: 0, updated: 1 });
  expect((await t.query(api.stories.get, { id: first.code! }))?.title).toBe("The Giant of Eppstein");
  expect(await t.query(api.discover.search, {})).toHaveLength(1);
});

test("importing the one-scene legends file again keeps a story already loaded in full", async () => {
  const { t } = await setupUsers();
  const full = legend("The Giant");
  const scenes = [
    { id: "s1", text: "A giant lived in the gorges.", illustrations: [] },
    { id: "s2", text: "Eppo set an iron net.", illustrations: [] },
  ];
  await t.mutation(internal.legends.importLegends, { legends: [{ ...full, story: { ...full.story, scenes } }] });
  const [card] = await t.query(api.discover.search, { text: "Giant" });

  await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant of Eppstein")] });
  const again = await t.query(api.stories.get, { id: card.code! });
  expect(again?.title).toBe("The Giant of Eppstein");
  expect(again?.scenes.map((scene) => scene.text)).toEqual(scenes.map((scene) => scene.text));
});

test("a legend's picture becomes its cover and illustration, and importing again keeps it", async () => {
  const { t } = await setupUsers();
  await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant")] });
  const picture = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: picture, alt: "Two dancers", credit: "FPO" });

  const [card] = await t.query(api.discover.search, { text: "Giant" });
  const story = await t.query(api.stories.get, { id: card.code! });
  expect(story?.cover).toMatchObject({ kind: "image", storageId: picture, alt: "Two dancers" });
  expect(story?.scenes[0].illustrations).toMatchObject([{ storageId: picture, alt: "Two dancers", credit: "FPO" }]);

  await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant of Eppstein")] });
  const again = await t.query(api.stories.get, { id: card.code! });
  expect(again?.title).toBe("The Giant of Eppstein");
  expect(again?.cover).toMatchObject({ kind: "image", storageId: picture });
  expect(again?.scenes[0].illustrations).toHaveLength(1);

  // A new picture replaces the old one, whose file is deleted.
  const next = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: next, alt: "Sleepers" });
  expect(await t.run(async (ctx) => await ctx.db.system.get("_storage", picture))).toBeNull();
});

test("a legend can have a cover of its own, apart from its illustration", async () => {
  const { t } = await setupUsers();
  await t.mutation(internal.legends.importLegends, { legends: [legend("The Dragon")] });
  const wide = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: wide, alt: "A long dragon" });
  const knight = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: knight, alt: "A knight", use: "cover" });

  const [card] = await t.query(api.discover.search, { text: "Dragon" });
  const story = await t.query(api.stories.get, { id: card.code! });
  expect(story?.cover).toMatchObject({ kind: "image", storageId: knight });
  expect(story?.scenes[0].illustrations).toMatchObject([{ storageId: wide }]);

  // Importing again keeps both.
  await t.mutation(internal.legends.importLegends, { legends: [legend("The Dragon")] });
  const again = await t.query(api.stories.get, { id: card.code! });
  expect(again?.cover).toMatchObject({ kind: "image", storageId: knight });
  expect(again?.scenes[0].illustrations).toMatchObject([{ storageId: wide }]);

  // A new illustration only leaves the cover alone.
  const other = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: other, alt: "Another", use: "illustration" });
  const last = await t.query(api.stories.get, { id: card.code! });
  expect(last?.cover).toMatchObject({ kind: "image", storageId: knight });
  expect(await t.run(async (ctx) => await ctx.db.system.get("_storage", wide))).toBeNull();
});

test("a full written text replaces the summary; importing the legends file again keeps the text and its source", async () => {
  const { t } = await setupUsers();
  await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant")] });
  const cover = await storeImage(t);
  await t.mutation(internal.legends.setPicture, { importId: "legend-1", storageId: cover, alt: "A giant", use: "cover" });

  const source = { kind: "reference" as const, detail: "  Brothers Grimm, Deutsche Sagen, no. 28  " };
  const scenes = [
    { id: "s1", text: "Long ago a giant lived on the rock." },
    { id: "s2", text: "A knight came with an iron net." },
  ];
  expect(await t.mutation(internal.legends.replaceText, { importId: "legend-1", scenes, source })).toEqual({ title: "The Giant", scenes: 2 });
  const read = async () => await t.run(async (ctx) => await ctx.db.query("stories").withIndex("by_importId", (q) => q.eq("importId", "legend-1")).unique());
  let story = (await read())!;
  expect(story.scenes?.map((s) => s.text)).toEqual(scenes.map((s) => s.text));
  expect(story.body).toBe("Long ago a giant lived on the rock.\n\nA knight came with an iron net.");
  expect(story.source).toEqual({ kind: "reference", detail: "Brothers Grimm, Deutsche Sagen, no. 28" });
  expect(story.cover).toMatchObject({ kind: "image", storageId: cover });

  // The legends file still has the one-scene summary and its old source: neither comes back.
  await t.mutation(internal.legends.importLegends, { legends: [legend("The Giant")] });
  story = (await read())!;
  expect(story.scenes).toHaveLength(2);
  expect(story.source).toEqual({ kind: "reference", detail: "Brothers Grimm, Deutsche Sagen, no. 28" });

  await expect(t.mutation(internal.legends.replaceText, { importId: "legend-1", scenes: [{ id: "s1", text: " " }], source })).rejects.toThrow("every scene needs text");
  await expect(t.mutation(internal.legends.replaceText, { importId: "legend-9", scenes, source })).rejects.toThrow("No story legend-9");
});

test("FPO pictures are hidden without deleting their files, the illustrator credit goes, and they can be put back", async () => {
  const { t } = await setupUsers();
  const own = await storeImage(t);
  const fpo = await storeImage(t);
  const base = legend("The Giant");
  const scenes = [
    {
      id: "s1",
      text: "A giant lived in the gorges.",
      illustrations: [
        { storageId: own, alt: "The giant" },
        { storageId: fpo, alt: "Masked figures", credit: "Placeholder (FPO) from a printed book, for a student project" },
      ],
    },
  ];
  await t.mutation(internal.legends.importLegends, { legends: [{ ...base, story: { ...base.story, scenes } }] });
  const storyId = await t.run(async (ctx) => (await ctx.db.query("stories").first())!._id);
  await t.run(async (ctx) => {
    const illustratorId = await ctx.db.insert("illustrators", { slug: "ingrid", name: "Ingrid", nameKey: "ingrid", links: [] });
    await ctx.db.insert("storyIllustrators", { storyId, illustratorId, order: 0 });
  });

  expect(await t.mutation(internal.legends.hideFpoPictures, { importId: "legend-1" })).toEqual({
    pictures: 1,
    cover: false,
    illustratorsRemoved: 1,
  });
  const hidden = await t.run(async (ctx) => ({
    story: await ctx.db.get(storyId),
    file: await ctx.storage.getUrl(fpo),
    links: await ctx.db.query("storyIllustrators").collect(),
  }));
  expect(hidden.story?.scenes?.[0].illustrations.map((i) => i.storageId)).toEqual([own]);
  expect(hidden.file).not.toBeNull();
  expect(hidden.links).toHaveLength(0);
  expect(await t.mutation(internal.legends.hideFpoPictures, { importId: "legend-1" })).toMatchObject({ pictures: 0 });

  expect(await t.mutation(internal.legends.restoreHiddenPictures, { importId: "legend-1" })).toBe(1);
  const back = await t.run(async (ctx) => ctx.db.get(storyId));
  expect(back?.scenes?.[0].illustrations.map((i) => i.storageId)).toEqual([own, fpo]);
});
