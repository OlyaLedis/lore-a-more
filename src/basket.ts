// "Our basket": the stories a family has told, kept only on this phone (localStorage), with no account
// and no sign-in. Nothing in it is ever sent anywhere. Beside it, a small "To tell" list of stories saved
// for later; a story leaves "To tell" when it's told.
//
// A story is "told" when the first two apples of the closing ritual fall (src/ritual.ts). The basket
// keeps every telling (its day and whether the third apple fell); a story shows once, with the day it
// was last told and three apples if the third ever fell for it, so an apple once fallen never goes away.
// No totals, counts, or streaks are shown anywhere.
//
// Saved stories from before the basket (Save, stored on the server per account) are copied once into
// "To tell" on the phone of whoever signs in (`migrateSaved`); the server keeps its rows.
//
// The rules are plain functions over a `Basket` value so they can be tested; `loadBasket` / `saveBasket`
// read and write it through any Storage-like object.

import { freshRitual, type RitualState } from './ritual'

// The name readers see. Change it here to rename the basket everywhere.
export const BASKET_NAME = 'Our basket'
export const TO_TELL_NAME = 'To tell'

export const STORAGE_KEY = 'storyplace.basket'

// What the phone remembers about a story, so the basket shows without a connection.
export type BasketStory = {
  id: string
  code?: string
  title: string
  category?: string
  place?: string
  lat?: number
  lng?: number
}

export type Telling = { day: string; thirdApple: boolean }

export type BasketEntry = BasketStory & { tellings: Telling[] }

export type ToTellEntry = BasketStory & { addedAt: number }

export type Basket = {
  version: 1
  told: BasketEntry[]
  toTell: ToTellEntry[]
  // Today's ritual for each story, by story id, so reopening the story the same day shows the apples
  // that fell; a new day starts fresh.
  rituals: Record<string, RitualState & { day: string }>
  // Accounts whose saved stories were already copied into "To tell" on this phone.
  migrated: string[]
}

export const emptyBasket = (): Basket => ({ version: 1, told: [], toTell: [], rituals: {}, migrated: [] })

type KeyValue = Pick<Storage, 'getItem' | 'setItem'>

export function loadBasket(storage: KeyValue | null): Basket {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return emptyBasket()
    const parsed = JSON.parse(raw) as Partial<Basket>
    if (parsed.version !== 1) return emptyBasket()
    return {
      ...emptyBasket(),
      ...parsed,
      told: Array.isArray(parsed.told) ? parsed.told : [],
      toTell: Array.isArray(parsed.toTell) ? parsed.toTell : [],
    }
  } catch {
    return emptyBasket()
  }
}

export function saveBasket(storage: KeyValue | null, basket: Basket) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(basket))
    return true
  } catch {
    return false
  }
}

// A story as the app loads it (stories.get), as the basket keeps it.
export function basketStoryOf(story: {
  _id: string
  code?: string
  title: string
  category?: string
  location?: { lat: number; lng: number; place?: string }
}): BasketStory {
  return {
    id: story._id,
    code: story.code,
    title: story.title,
    category: story.category,
    place: story.location?.place,
    lat: story.location?.lat,
    lng: story.location?.lng,
  }
}

// Only the fields the phone keeps, whatever the caller passes.
function snapshot(story: BasketStory): BasketStory {
  const { id, code, title, category, place, lat, lng } = story
  return { id, code, title, category, place, lat, lng }
}

export const isTold = (basket: Basket, id: string) => basket.told.some((e) => e.id === id)
export const isToTell = (basket: Basket, id: string) => basket.toTell.some((e) => e.id === id)

// Save a story for later. A story already told isn't added again.
export function addToTell(basket: Basket, story: BasketStory, now = Date.now()): Basket {
  if (isToTell(basket, story.id) || isTold(basket, story.id)) return basket
  return { ...basket, toTell: [{ ...snapshot(story), addedAt: now }, ...basket.toTell] }
}

export function removeToTell(basket: Basket, id: string): Basket {
  return { ...basket, toTell: basket.toTell.filter((e) => e.id !== id) }
}

// The story was told today (the first two apples fell). Puts it in the basket, or adds today's telling;
// telling it again the same day updates that telling, and the third apple, once fallen, stays.
export function tell(basket: Basket, story: BasketStory, day: string, thirdApple: boolean): Basket {
  const existing = basket.told.find((e) => e.id === story.id)
  const tellings = existing?.tellings ?? []
  const same = tellings.find((t) => t.day === day)
  const updated: Telling[] = same
    ? tellings.map((t) => (t === same ? { day, thirdApple: t.thirdApple || thirdApple } : t))
    : [...tellings, { day, thirdApple }]
  const entry: BasketEntry = { ...snapshot(story), tellings: updated }
  return {
    ...basket,
    // Most recently told first.
    told: [entry, ...basket.told.filter((e) => e.id !== story.id)],
    toTell: basket.toTell.filter((e) => e.id !== story.id),
  }
}

export function lastTold(entry: BasketEntry) {
  return entry.tellings.reduce((latest, t) => (t.day > latest ? t.day : latest), '')
}

// How many apples fell for this story: two, or three if the third ever fell.
export function applesOf(entry: BasketEntry): 2 | 3 {
  return entry.tellings.some((t) => t.thirdApple) ? 3 : 2
}

export function ritualFor(basket: Basket, id: string, day: string): RitualState {
  const saved = basket.rituals[id]
  if (!saved || saved.day !== day) return freshRitual
  const { teller, listener, answer, sent } = saved
  return { teller, listener, answer, sent }
}

// Keeps only today's ritual for each story, so old ones don't pile up.
export function setRitual(basket: Basket, id: string, day: string, state: RitualState): Basket {
  const rituals = Object.fromEntries(Object.entries(basket.rituals).filter(([, r]) => r.day === day))
  return { ...basket, rituals: { ...rituals, [id]: { ...state, day } } }
}

// Copies an account's saved stories (from before the basket) into "To tell", once per account on this
// phone. Stories already told or already in "To tell" are left as they are; nothing is removed.
export function migrateSaved(basket: Basket, accountId: string, saved: BasketStory[], now = Date.now()): Basket {
  if (basket.migrated.includes(accountId)) return basket
  let next = basket
  // Oldest first, each placed on top, so the newest saved story ends up first.
  saved.forEach((story, i) => {
    next = addToTell(next, story, now + i)
  })
  return { ...next, migrated: [...next.migrated, accountId] }
}
