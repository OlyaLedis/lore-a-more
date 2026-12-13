// The files that hold a story in three languages (stories/<code>/ in the repo; rules in TRANSLATION.md):
//
//   stories/SP-HB8KC6/meta.json   { "original": "ru", "title": "Siegfried on Dragon Rock" }
//   stories/SP-HB8KC6/ru.md       the original
//   stories/SP-HB8KC6/de.md       translations (a missing one is simply not translated yet)
//   stories/SP-HB8KC6/en.md
//
// Each .md file is the title, then each scene with text under its scene id from the app:
//
//   # Siegfried on Dragon Rock
//
//   ## s1 The secret of Dragon Rock      ← the words after the id are a note for people, not shown
//
//   King Gilbald ruled in Worms on the Rhine. …
//
//   {{flag-shots}}                        ← an insert, on a line of its own, the same in every language
//
// Picture-only scenes have no text, so they have no heading; pictures stay with the story in the app.
// Used by scripts/story-languages.ts; pure functions, so they can be tested.

export type StoryFileLanguage = 'ru' | 'de' | 'en'
export const FILE_LANGUAGES: StoryFileLanguage[] = ['ru', 'de', 'en']

export type StoryFile = { title: string; scenes: { sceneId: string; text: string }[] }
// `importId`: a curated legend's id (legend-04), the same on dev and production, where story codes differ.
export type StoryMeta = { original: StoryFileLanguage; title?: string; importId?: string }

const SCENE_HEADING = /^##\s+([A-Za-z0-9][\w-]*)(?:\s.*)?$/
const TITLE = /^#\s+(.+)$/

export function parseStoryFile(md: string, name = 'file'): StoryFile {
  const lines = md.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  let title = ''
  const scenes: { sceneId: string; lines: string[] }[] = []
  lines.forEach((line, i) => {
    const heading = SCENE_HEADING.exec(line)
    if (heading) {
      scenes.push({ sceneId: heading[1], lines: [] })
      return
    }
    const titled = TITLE.exec(line)
    if (titled && !scenes.length) {
      if (title) throw new Error(`${name}, line ${i + 1}: a second title.`)
      title = titled[1].trim()
      return
    }
    if (/^#/.test(line)) throw new Error(`${name}, line ${i + 1}: headings are "# Title" and "## s1" (a scene id), not "${line.slice(0, 40)}".`)
    if (scenes.length) scenes[scenes.length - 1].lines.push(line)
    else if (line.trim()) throw new Error(`${name}, line ${i + 1}: text before the first scene ("## s1").`)
  })
  if (!title) throw new Error(`${name}: no title ("# …" on the first line).`)
  if (!scenes.length) throw new Error(`${name}: no scenes ("## s1", "## s2", …).`)
  return {
    title,
    scenes: scenes.map((s) => ({
      sceneId: s.sceneId,
      // Paragraphs keep their blank lines; extra blank lines collapse to one.
      text: s.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    })),
  }
}

export function formatStoryFile(file: StoryFile): string {
  return `# ${file.title}\n\n${file.scenes.map((s) => `## ${s.sceneId}\n\n${s.text.trim()}\n`).join('\n')}`
}

export function parseMeta(json: string, name = 'meta.json'): StoryMeta {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new Error(`${name}: not valid JSON.`)
  }
  const original = (data as { original?: unknown })?.original
  if (!FILE_LANGUAGES.includes(original as StoryFileLanguage)) throw new Error(`${name}: "original" must be "ru", "de" or "en".`)
  const { title, importId } = data as { title?: unknown; importId?: unknown }
  return {
    original: original as StoryFileLanguage,
    title: typeof title === 'string' ? title : undefined,
    importId: typeof importId === 'string' && importId ? importId : undefined,
  }
}
