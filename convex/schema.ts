import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { ageRange, storedCategory, storedTheme, storySource } from "./taxonomy";

export const storyStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
);

// Category, age, themes, and source. Required for new submissions and edits, but optional here because
// stories written before they existed have none; those are never given made-up values.
export const storyMetadata = {
  // Includes retired categories, which older stories may still have (see legacyCategory).
  category: v.optional(storedCategory),
  ageRange: v.optional(ageRange),
  // Includes retired themes, which older stories may still have (see legacyTheme).
  themes: v.optional(v.array(storedTheme)),
  source: v.optional(storySource),
};

// An illustration in a scene. Files live in Convex storage.
export const illustration = v.object({
  storageId: v.id("_storage"),
  // Describes the picture for readers who can't see it. Required.
  alt: v.string(),
  // Who made the picture, if the author wants to credit them.
  credit: v.optional(v.string()),
  // An animated version of the picture (a short silent video whose first frame matches it). The picture
  // stays the still the reader sees; the video plays once when they tap play (AnimatedIllustration).
  video: v.optional(v.id("_storage")),
  // What tapping the picture shows, for the line under it: "Tap the picture to see the giant’s shadow".
  videoLabel: v.optional(v.string()),
  // The video plays by itself, silently and over and over, in place of the still (a gentle loop, such as
  // dresses floating in the air), instead of once on a tap. With reduced motion only the still shows.
  videoLoop: v.optional(v.boolean()),
  // Shown smaller than usual: a share of its normal size, 0.25 to 1 ("0.75" = three quarters). Set by hand
  // for a picture that looks too big on the page; most pictures have none.
  size: v.optional(v.number()),
});

// One part of a story, in reading order. Stories written before scenes existed have no `scenes`;
// they're read as a single scene made from `body`. The stable `id` lets later additions attach to a
// scene, e.g. an optional sound cue such as { cue: "forest", label: "Play forest sounds" } can be
// added as an optional field without migrating existing scenes.
export const scene = v.object({
  id: v.string(),
  text: v.string(),
  illustrations: v.array(illustration),
});

// A story's card cover. "image" shows a picture inside a white paper frame; `scale`, `x`, and `y` are
// display settings only (the uploaded file is never cropped or changed). "colors" is the author's
// choice of the colorful category cover. Stories without `cover` use their first illustration, or
// the colorful cover if they have none.
export const COVER_SCALE = { min: 0.5, max: 3 };
export const COVER_OFFSET = 0.5;
export const storyCover = v.union(
  v.object({
    kind: v.literal("image"),
    storageId: v.id("_storage"),
    alt: v.string(),
    credit: v.optional(v.string()),
    // A stand-in borrowed from another story's tile until this story has a drawing of its own
    // (`covers:fillPlaceholders`). Several stories then share one file, which is why
    // `deleteUnusedFiles` keeps a file while any story's cover still uses it.
    placeholder: v.optional(v.boolean()),
    // 1 fits the whole picture inside the frame's margins.
    scale: v.number(),
    // Offsets as fractions of the frame's inner width/height, from -0.5 to 0.5.
    x: v.number(),
    y: v.number(),
  }),
  v.object({ kind: v.literal("colors") }),
);

// How precisely the pin marks the story's place. A town's center is "area", never "exact".
export const locationPrecision = v.union(
  v.literal("exact"),
  v.literal("area"),
  v.literal("uncertain"),
);

export const storyLocation = v.object({
  lat: v.number(),
  lng: v.number(),
  // Optional human-readable label, e.g. "Kyiv, Ukraine".
  place: v.optional(v.string()),
  // Missing on stories pinned before precision was recorded.
  precision: v.optional(locationPrecision),
});

export default defineSchema({
  ...authTables,
  // Same fields as authTables.users, plus the admin flag. Admins review submissions.
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    isAdmin: v.optional(v.boolean()),
    // The reader's age range, used to filter Top Picks. Not set until the reader chooses one.
    ageRange: v.optional(ageRange),
  })
    .index("email", ["email"])
    .index("phone", ["phone"]),
  stories: defineTable({
    title: v.string(),
    // The language the story is written in (convex/translations.ts). Missing on older stories: English.
    originalLanguage: v.optional(v.union(v.literal("en"), v.literal("de"), v.literal("ru"))),
    // One sentence about something to look for at the place ("Look for the dent in the rock…"),
    // shown after the closing ritual. Written by the author, never generated.
    lookFor: v.optional(v.string()),
    // The whole text. For stories with scenes it's derived from them, so feeds and search keep working.
    body: v.string(),
    scenes: v.optional(v.array(scene)),
    cover: v.optional(storyCover),
    // Optional pen name shown as the byline; the account itself stays private.
    author: v.optional(v.string()),
    authorId: v.id("users"),
    status: storyStatus,
    // Set when approved, so the feed is ordered by publish time rather than submission time.
    approvedAt: v.optional(v.number()),
    // Where the story takes place. Optional so stories without a pin (and older ones) stay valid.
    location: v.optional(storyLocation),
    ...storyMetadata,
    // Title, place, category, themes, and pen name, for the search index. Kept in sync by every
    // write to those fields; `stories:backfillSearchText` fills it for stories written before search.
    searchText: v.optional(v.string()),
    // Set when an approved edit replaced the published version.
    editedAt: v.optional(v.number()),
    // The permanent public code used in links, e.g. "SP-7K3QX9" (see storyCodes.ts). Optional only
    // because stories saved before codes get theirs from `storyCodes:backfill`.
    code: v.optional(v.string()),
    // For stories imported from a curated collection (the place-bound legends), its key there, e.g.
    // "legend-93", so importing again updates the story instead of adding a copy.
    importId: v.optional(v.string()),
  })
    .index("by_status_and_approvedAt", ["status", "approvedAt"])
    // Missing fields sort before numbers, so a range on location.lat selects only stories with a pin.
    .index("by_status_and_lat", ["status", "location.lat"])
    .index("by_status_and_category_and_approvedAt", ["status", "category", "approvedAt"])
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["status", "category"] })
    .index("by_authorId", ["authorId"])
    .index("by_code", ["code"])
    .index("by_importId", ["importId"])
    .index("by_coverStorageId", ["cover.storageId"]),
  // An author's edit to an already-published story, waiting for review (or rejected). Readers keep
  // seeing the story's current fields until it's approved. At most one per story: editing again
  // replaces it. Edits to never-published stories change the story directly instead.
  storyRevisions: defineTable({
    storyId: v.id("stories"),
    authorId: v.id("users"),
    title: v.string(),
    originalLanguage: v.optional(v.union(v.literal("en"), v.literal("de"), v.literal("ru"))),
    // One sentence about something to look for at the place ("Look for the dent in the rock…"),
    // shown after the closing ritual. Written by the author, never generated.
    lookFor: v.optional(v.string()),
    body: v.string(),
    scenes: v.optional(v.array(scene)),
    cover: v.optional(storyCover),
    author: v.optional(v.string()),
    location: v.optional(storyLocation),
    ...storyMetadata,
    status: v.union(v.literal("pending"), v.literal("rejected")),
    submittedAt: v.number(),
  })
    .index("by_storyId", ["storyId"])
    .index("by_status_and_submittedAt", ["status", "submittedAt"])
    .index("by_coverStorageId", ["cover.storageId"]),

  // One row each time a family finishes the closing ritual (convex/rituals.ts). Anonymous by design:
  // only the story, whether the third apple fell ("we talked"), and the day. No user, device, name,
  // place, or IP; children use the app.
  rituals: defineTable({
    storyId: v.id("stories"),
    thirdApple: v.boolean(),
    // "2026-12-12" (UTC), never a time of day.
    day: v.string(),
  }).index("by_storyId", ["storyId"]),

  // Per-reader history. Only ever read for the signed-in user; one row per reader and story.
  savedStories: defineTable({
    userId: v.id("users"),
    storyId: v.id("stories"),
    savedAt: v.number(),
  })
    .index("by_userId_and_savedAt", ["userId", "savedAt"])
    .index("by_userId_and_storyId", ["userId", "storyId"])
    .index("by_storyId", ["storyId"]),
  // "Recently Played": stories the reader opened.
  storyViews: defineTable({
    userId: v.id("users"),
    storyId: v.id("stories"),
    viewedAt: v.number(),
  })
    .index("by_userId_and_viewedAt", ["userId", "viewedAt"])
    .index("by_userId_and_storyId", ["userId", "storyId"])
    .index("by_storyId", ["storyId"]),
  // "Places You've Been": only from deliberate actions in the app, never from background tracking.
  // "marked" = Mark as visited; the others = opened or saved the story while near its place.
  placeVisits: defineTable({
    userId: v.id("users"),
    storyId: v.id("stories"),
    visitedAt: v.number(),
    how: v.union(v.literal("marked"), v.literal("opened_here"), v.literal("saved_here")),
  })
    .index("by_userId_and_visitedAt", ["userId", "visitedAt"])
    .index("by_userId_and_storyId", ["userId", "storyId"])
    .index("by_storyId", ["storyId"]),

  // Who uploaded a file. A separately uploaded cover is accepted only from the author who uploaded
  // it, so a story can never show a picture that belongs to someone else's story.
  uploads: defineTable({
    storageId: v.id("_storage"),
    userId: v.id("users"),
  }).index("by_storageId", ["storageId"]),

  // Where a reader stopped in reading mode: a paragraph or picture anchor like "s2:3".
  readingPositions: defineTable({
    userId: v.id("users"),
    storyId: v.id("stories"),
    anchor: v.string(),
    updatedAt: v.number(),
  })
    .index("by_userId_and_storyId", ["userId", "storyId"])
    .index("by_storyId", ["storyId"]),

  // Editorial collections, curated by admins without editing the stories themselves.
  collectionEntries: defineTable({
    collection: v.literal("seasonal"),
    storyId: v.id("stories"),
    addedAt: v.number(),
  })
    .index("by_collection_and_addedAt", ["collection", "addedAt"])
    .index("by_collection_and_storyId", ["collection", "storyId"])
    .index("by_storyId", ["storyId"]),

  // A legendary being as one tradition tells it, for the grown-up telling the story: what people
  // believed, what it does, and questions to ask. Drafted from source excerpts and reviewed by an
  // editor (scripts/import-character-cards.ts); see convex/characters.ts.
  characterCards: defineTable({
    // Matches a card file when it's loaded again.
    slug: v.string(),
    name: v.string(),
    localName: v.string(),
    region: v.string(),
    ageRange,
    beliefs: v.array(v.string()),
    plots: v.array(v.string()),
    questions: v.array(v.string()),
    // The excerpts' full citations.
    sources: v.array(v.string()),
  }).index("by_slug", ["slug"]),

  // Which stories a character appears in. One being (a devil, say) can be in many.
  characterStories: defineTable({
    characterId: v.id("characterCards"),
    storyId: v.id("stories"),
  })
    .index("by_characterId", ["characterId"])
    .index("by_storyId", ["storyId"]),

  // An artist who illustrates stories, with a public profile at /illustrator/<slug> that works as a small
  // portfolio. Managed by admins (convex/illustrators.ts); only the name is required.
  illustrators: defineTable({
    // In the profile's link; set from the name when the profile is made and never changed, so shared links last.
    slug: v.string(),
    name: v.string(),
    // The name in lower case, so the same artist isn't added twice.
    nameKey: v.string(),
    photo: v.optional(v.id("_storage")),
    // The banner at the top of their page; without one, the page shows their stories' pictures there.
    cover: v.optional(v.id("_storage")),
    bio: v.optional(v.string()),
    // Where the artist lives ("Helsinki, Finland"), shown as "Based in …". Not where their stories happen.
    basedIn: v.optional(v.string()),
    website: v.optional(v.string()),
    // Instagram, Behance, LinkedIn, and so on (https links, at most 8).
    links: v.array(v.string()),
  })
    .index("by_slug", ["slug"])
    .index("by_nameKey", ["nameKey"]),

  // A story's text in one language (convex/translations.ts), loaded from hand-checked files in the repo
  // (stories/<code>/<language>.md): the title and every scene with text, by the story's scene ids.
  // `isOriginal` marks the language the story was first told in (meta.json).
  storyTranslations: defineTable({
    storyId: v.id("stories"),
    language: v.union(v.literal("en"), v.literal("de"), v.literal("ru")),
    isOriginal: v.boolean(),
    title: v.string(),
    scenes: v.array(v.object({ sceneId: v.string(), text: v.string() })),
    importedAt: v.number(),
  }).index("by_storyId_and_language", ["storyId", "language"]),

  // Someone reading a story aloud in their own voice (convex/recordings.ts). Every recording waits for an
  // admin; only approved ones play anywhere. "public" ones are listed on the story page; "link" ones only
  // open from their share link or a postcard's QR code (/listen/<shareSlug>). Deleting one removes the
  // audio and the narrator's name but keeps this row, so a printed QR code shows "no longer available"
  // with the story instead of an error. `_creationTime` is when it was sent.
  //
  // A recording is made scene by scene (`sceneClips`, one per scene with text, see readingScenes.ts) or
  // uploaded as one file (`audioFileId`) whose scene changes the person marks by ear (`sceneStarts`).
  // Recordings sent before scenes are one file with no marks, and play without following the text.
  // Until it's sent, a recording is a "draft" the person can come back to (one per story).
  recordings: defineTable({
    storyId: v.id("stories"),
    userId: v.id("users"),
    // Empty while a draft.
    narratorName: v.string(),
    language: v.union(v.literal("en"), v.literal("de"), v.literal("ru")),
    // One uploaded file. Missing for recordings made scene by scene, and once deleted.
    audioFileId: v.optional(v.id("_storage")),
    // For an uploaded file: where each reading scene starts, in seconds (the first is 0).
    sceneStarts: v.optional(v.array(v.number())),
    // Scene by scene: one clip per reading scene. `trimStart` / `trimEnd` skip the silence found at the
    // start and end of the clip (the file itself is kept as recorded).
    sceneClips: v.optional(
      v.array(
        v.object({
          sceneIndex: v.number(),
          audioFileId: v.id("_storage"),
          durationSec: v.number(),
          trimStart: v.number(),
          trimEnd: v.number(),
        }),
      ),
    ),
    // What plays, in total (trimmed clips added up).
    durationSec: v.number(),
    visibility: v.union(v.literal("public"), v.literal("link")),
    status: v.union(v.literal("draft"), v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    submittedAt: v.optional(v.number()),
    rejectionReason: v.optional(v.string()),
    // Random and unguessable, for /listen/<shareSlug>.
    shareSlug: v.string(),
    consentGiven: v.boolean(),
    containsChildVoice: v.boolean(),
    parentConsentGiven: v.optional(v.boolean()),
    reviewedAt: v.optional(v.number()),
    reviewedBy: v.optional(v.id("users")),
    deletedAt: v.optional(v.number()),
  })
    .index("by_shareSlug", ["shareSlug"])
    .index("by_userId", ["userId"])
    .index("by_status", ["status"])
    .index("by_storyId_and_status", ["storyId", "status"]),

  // A postcard made from an approved recording (convex/postcards.ts): one of the story's pictures on the
  // front; a message, "I was here", a small map and a QR code to the recording on the back. The print
  // files are drawn in the browser (A6 with bleed, 300 dpi) and stored here, for the PDF download now and
  // for mailed postcards later. Illustrations have no ids of their own, so the front is the picture's
  // storage id. `_creationTime` is when it was made.
  postcards: defineTable({
    recordingId: v.id("recordings"),
    userId: v.id("users"),
    illustrationId: v.id("_storage"),
    // The story's first credited illustrator, for the credit (and a future royalty share).
    illustratorId: v.optional(v.id("illustrators")),
    message: v.string(),
    placeName: v.string(),
    visitDate: v.string(),
    showMap: v.boolean(),
    frontImageFileId: v.optional(v.id("_storage")),
    backImageFileId: v.optional(v.id("_storage")),
    pdfFileId: v.optional(v.id("_storage")),
  })
    .index("by_userId", ["userId"])
    .index("by_recordingId", ["recordingId"]),

  // An author asking for their published story to be illustrated, by one illustrator or by anyone
  // (`illustratorId` left out). Requests go to an admin first, who passes them on to the artist outside the
  // app ("sent") or doesn't ("declined"); illustrators have no accounts or email here. The author can
  // withdraw a request while it's waiting. A story has at most one open request (waiting or sent).
  illustrationRequests: defineTable({
    storyId: v.id("stories"),
    requesterId: v.id("users"),
    illustratorId: v.optional(v.id("illustrators")),
    message: v.optional(v.string()),
    status: v.union(v.literal("waiting"), v.literal("sent"), v.literal("declined"), v.literal("withdrawn")),
    decidedAt: v.optional(v.number()),
  })
    .index("by_storyId", ["storyId"])
    .index("by_status", ["status"])
    .index("by_requesterId", ["requesterId"]),

  // Who illustrated a story, in credit order. A story can have several illustrators.
  storyIllustrators: defineTable({
    storyId: v.id("stories"),
    illustratorId: v.id("illustrators"),
    order: v.number(),
  })
    .index("by_storyId", ["storyId"])
    .index("by_illustratorId", ["illustratorId"]),

  // Pictures taken off a story without deleting their files (the FPO pictures from a printed book), so
  // they can be put back: `legends:hideFpoPictures` / `legends:restoreHiddenPictures`.
  hiddenPictures: defineTable({
    storyId: v.id("stories"),
    // The scene and position the picture had; absent for the story's cover.
    sceneId: v.optional(v.string()),
    index: v.optional(v.number()),
    illustration: v.optional(illustration),
    cover: v.optional(storyCover),
  }).index("by_storyId", ["storyId"]),
});
