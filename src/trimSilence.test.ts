import { describe, expect, test } from 'vitest'
import { boundsFromLevels } from './trimSilence'

describe('trimming silence', () => {
  test('skips the quiet start and end, keeping a little around the voice', () => {
    // 1 s of quiet, 2 s of voice, 1.5 s of quiet, in 20 ms windows.
    const levels = [...Array(50).fill(0.002), ...Array(100).fill(0.2), ...Array(75).fill(0.002)]
    const b = boundsFromLevels(levels)!
    expect(b.start).toBeCloseTo(0.75)
    expect(b.end).toBeCloseTo(3.4)
  })

  test('nothing but quiet: nothing found', () => {
    expect(boundsFromLevels(Array(100).fill(0.003))).toBeNull()
  })
})
