import { describe, expect, test } from 'vitest'
import { answerThird, freshRitual, isTold, tapApple, thirdFell, thirdUnlocked } from './ritual'

describe('closing ritual', () => {
  test('the third apple is locked until the first two are tapped', () => {
    expect(thirdUnlocked(freshRitual)).toBe(false)
    const teller = tapApple(freshRitual, 'teller')
    expect(thirdUnlocked(teller)).toBe(false)
    const listener = tapApple(freshRitual, 'listener')
    expect(thirdUnlocked(listener)).toBe(false)
    const both = tapApple(teller, 'listener')
    expect(thirdUnlocked(both)).toBe(true)
    expect(isTold(both)).toBe(true)
  })

  test('answering while locked changes nothing', () => {
    const teller = tapApple(freshRitual, 'teller')
    expect(answerThird(freshRitual, 'yes')).toBe(freshRitual)
    expect(answerThird(teller, 'yes')).toBe(teller)
  })

  test('"Yes, we talked" fills the third apple; "Not this time" leaves it waiting', () => {
    const both = tapApple(tapApple(freshRitual, 'teller'), 'listener')
    const yes = answerThird(both, 'yes')
    expect(yes.answer).toBe('yes')
    expect(thirdFell(yes)).toBe(true)
    const no = answerThird(both, 'no')
    expect(no.answer).toBe('no')
    expect(thirdFell(no)).toBe(false)
  })

  test('an answer is given once, and fallen apples stay fallen', () => {
    const both = tapApple(tapApple(freshRitual, 'teller'), 'listener')
    const no = answerThird(both, 'no')
    expect(answerThird(no, 'yes')).toBe(no)
    expect(tapApple(both, 'teller')).toBe(both)
  })
})
