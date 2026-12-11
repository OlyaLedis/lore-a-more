// Finds where the voice starts and ends in a scene clip, so the silence before and after it is skipped
// when it plays (convex/recordings.ts keeps the file as recorded, with `trimStart` / `trimEnd`). Done in
// the browser: it decodes the clip and looks for the first and last moments clearly louder than the
// quietest part. No AI, only loudness.

const WINDOW_SEC = 0.02
// Kept around the voice, so a soft first breath or last word isn't cut.
const PAD_BEFORE = 0.25
const PAD_AFTER = 0.4

// `heard` is false when nothing in the clip is clearly louder than the rest (an empty take).
export type Bounds = { duration: number; start: number; end: number; heard: boolean }

export function boundsFromLevels(levels: number[], windowSec = WINDOW_SEC): { start: number; end: number } | null {
  if (levels.length === 0) return null
  const loudest = Math.max(...levels)
  const sorted = [...levels].sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.1)]
  // Clearly above the background, and a fair share of the loudest moment.
  const threshold = Math.max(0.01, floor * 3, loudest * 0.08)
  const first = levels.findIndex((l) => l >= threshold)
  if (first < 0 || loudest < 0.01) return null
  let last = levels.length - 1
  while (levels[last] < threshold) last--
  const duration = levels.length * windowSec
  return { start: Math.max(0, first * windowSec - PAD_BEFORE), end: Math.min(duration, (last + 1) * windowSec + PAD_AFTER) }
}

export async function speechBounds(blob: Blob, fallbackDuration: number): Promise<Bounds> {
  let context: AudioContext | null = null
  try {
    context = new AudioContext()
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    const data = buffer.getChannelData(0)
    const size = Math.max(1, Math.round(buffer.sampleRate * WINDOW_SEC))
    const levels: number[] = []
    for (let i = 0; i < data.length; i += size) {
      let sum = 0
      const end = Math.min(data.length, i + size)
      for (let j = i; j < end; j++) sum += data[j] * data[j]
      levels.push(Math.sqrt(sum / (end - i)))
    }
    const found = boundsFromLevels(levels, size / buffer.sampleRate)
    const duration = buffer.duration
    return found ? { duration, start: found.start, end: Math.min(duration, found.end), heard: true } : { duration, start: 0, end: duration, heard: false }
  } catch {
    // Can't decode here: play it whole.
    return { duration: fallbackDuration, start: 0, end: fallbackDuration, heard: true }
  } finally {
    void context?.close()
  }
}
