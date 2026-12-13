// The closing ritual at the end of every story, borrowed from Armenian tales: "Three apples fell from
// heaven: one for the teller, one for the listener and one for the one who heeds the teller."
//
// The teller taps the first apple, the child the second. The third waits until both have fallen; tapping
// it asks the teller "Did your listener ask a question or talk about the story?". "Yes, we talked" fills
// it; "Not this time" leaves it waiting, warmly, for next time. Apples are never points: nothing here is
// counted, totalled, or compared.
//
// This file is only the rules, so they can be tested without a browser. The apples are drawn by
// src/components/ClosingRitual.tsx; a finished ritual goes into the basket (src/basket.ts).

export type Answer = 'yes' | 'no'

export type RitualState = {
  teller: boolean
  listener: boolean
  // The teller's answer to the question behind the third apple; null until answered.
  answer: Answer | null
  // Whether the anonymous record of this ritual reached the server (convex/rituals.ts).
  sent: boolean
}

export const freshRitual: RitualState = { teller: false, listener: false, answer: null, sent: false }

// The story is "told" (and goes into the basket) once the first two apples have fallen.
export function isTold(state: RitualState) {
  return state.teller && state.listener
}

// The third apple can be tapped only after the first two.
export function thirdUnlocked(state: RitualState) {
  return isTold(state)
}

// An apple, once fallen, stays fallen: tapping it again changes nothing.
export function tapApple(state: RitualState, apple: 'teller' | 'listener'): RitualState {
  return state[apple] ? state : { ...state, [apple]: true }
}

// The teller's answer. Refused while the third apple is locked, and given once per ritual.
export function answerThird(state: RitualState, answer: Answer): RitualState {
  if (!thirdUnlocked(state) || state.answer) return state
  return { ...state, answer }
}

export function thirdFell(state: RitualState) {
  return state.answer === 'yes'
}

// The day on the phone, as "2026-12-12": a ritual belongs to the day it was told.
export function today(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
