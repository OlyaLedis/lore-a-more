// The scenes a person reads aloud when recording a story scene by scene (convex/recordings.ts): every
// scene with text, in order, by its index in the story's scenes (`sceneIndex`). Picture-only scenes (an
// opening picture, the importer's overflow) have nothing to read, so they get no clip. Each scene shows
// one picture while it's read and played: its own first picture, or else the last picture before it (so
// the opening picture goes with the first words), or none. Shared by the server and the browser.
import { stripInserts } from './inserts'

// Insert markers ({{flag-shots}}) aren't read aloud, so they're left out of the text here.
export function readingScenes<P>(scenes: { text: string; illustrations: P[] }[]) {
  const out: { sceneIndex: number; text: string; picture: P | null }[] = []
  let last: P | null = null
  scenes.forEach((scene, sceneIndex) => {
    const own = scene.illustrations[0] ?? null
    const text = stripInserts(scene.text)
    if (text) out.push({ sceneIndex, text, picture: own ?? last })
    const final = scene.illustrations[scene.illustrations.length - 1]
    if (final !== undefined) last = final
  })
  return out
}
