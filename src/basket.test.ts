import { describe, expect, test } from 'vitest'
import {
  STORAGE_KEY,
  addToTell,
  applesOf,
  emptyBasket,
  isToTell,
  isTold,
  lastTold,
  loadBasket,
  migrateSaved,
  ritualFor,
  saveBasket,
  setRitual,
  tell,
  type BasketStory,
} from './basket'
import { freshRitual } from './ritual'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

const giant: BasketStory = { id: 'g1', code: 'SP-MC4YNB', title: 'The Giant of Eppstein', place: 'Eppstein, Germany', lat: 50.14, lng: 8.39 }
const ford: BasketStory = { id: 'f1', code: 'SP-HGXDED', title: 'The Ford of the Franks', place: 'Frankfurt' }

describe('the basket on the phone', () => {
  test('is saved locally and read back', () => {
    const storage = memoryStorage()
    const basket = tell(addToTell(emptyBasket(), ford), giant, '2026-12-12', true)
    expect(saveBasket(storage, basket)).toBe(true)
    expect(storage.data.has(STORAGE_KEY)).toBe(true)
    expect(loadBasket(storage)).toEqual(basket)
  })

  test('starts empty without storage, with nothing saved, or with unreadable data', () => {
    expect(loadBasket(null)).toEqual(emptyBasket())
    expect(loadBasket(memoryStorage())).toEqual(emptyBasket())
    const broken = memoryStorage()
    broken.setItem(STORAGE_KEY, '{not json')
    expect(loadBasket(broken)).toEqual(emptyBasket())
    const throwing = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    expect(loadBasket(throwing)).toEqual(emptyBasket())
    expect(saveBasket(throwing, emptyBasket())).toBe(false)
  })

  test('a told story moves from "To tell" into the basket', () => {
    let basket = addToTell(emptyBasket(), giant)
    expect(isToTell(basket, giant.id)).toBe(true)
    basket = tell(basket, giant, '2026-12-12', false)
    expect(isToTell(basket, giant.id)).toBe(false)
    expect(isTold(basket, giant.id)).toBe(true)
    // A told story isn't saved for later again.
    expect(addToTell(basket, giant)).toBe(basket)
  })

  test('shows two apples, or three once the third has fallen, and the last day told', () => {
    let basket = tell(emptyBasket(), giant, '2026-12-01', false)
    expect(applesOf(basket.told[0])).toBe(2)
    basket = tell(basket, giant, '2026-12-05', true)
    basket = tell(basket, giant, '2026-12-12', false)
    expect(basket.told).toHaveLength(1)
    expect(applesOf(basket.told[0])).toBe(3)
    expect(lastTold(basket.told[0])).toBe('2026-12-12')
    // Telling it again the same day updates that telling; the third apple stays.
    basket = tell(basket, giant, '2026-12-05', false)
    expect(basket.told[0].tellings.filter((t) => t.day === '2026-12-05')).toEqual([{ day: '2026-12-05', thirdApple: true }])
  })

  test('keeps only the story card fields, never anything else passed in', () => {
    const basket = tell(emptyBasket(), { ...giant, email: 'x@example.com' } as BasketStory, '2026-12-12', false)
    expect(Object.keys(basket.told[0]).sort()).toEqual(['category', 'code', 'id', 'lat', 'lng', 'place', 'tellings', 'title'])
  })

  test("remembers today's apples, and starts fresh on a new day", () => {
    const state = { ...freshRitual, teller: true }
    const basket = setRitual(emptyBasket(), giant.id, '2026-12-12', state)
    expect(ritualFor(basket, giant.id, '2026-12-12')).toEqual(state)
    expect(ritualFor(basket, giant.id, '2026-12-13')).toEqual(freshRitual)
    // Yesterday's rituals are dropped when today's is saved.
    const next = setRitual(basket, ford.id, '2026-12-13', state)
    expect(Object.keys(next.rituals)).toEqual([ford.id])
  })
})

describe('saved stories from before the basket', () => {
  test('are copied into "To tell" once per account, newest first, keeping what is there', () => {
    let basket = tell(emptyBasket(), giant, '2026-12-12', true)
    const other: BasketStory = { id: 'o1', title: 'The Blood Linden' }
    basket = migrateSaved(basket, 'user-1', [ford, giant, other], 1000)
    // Already told: stays in the basket, not added to "To tell".
    expect(basket.toTell.map((s) => s.id)).toEqual(['o1', 'f1'])
    expect(isTold(basket, giant.id)).toBe(true)
    expect(basket.migrated).toEqual(['user-1'])
    // A second time for the same account changes nothing, even if a story was taken off "To tell".
    const after = { ...basket, toTell: basket.toTell.filter((s) => s.id !== 'o1') }
    expect(migrateSaved(after, 'user-1', [ford, giant, other])).toBe(after)
    // Another account on the same phone adds its own.
    const third: BasketStory = { id: 't1', title: 'Saint Bilhilde' }
    expect(migrateSaved(after, 'user-2', [third]).toTell.map((s) => s.id)).toEqual(['t1', 'f1'])
  })
})
