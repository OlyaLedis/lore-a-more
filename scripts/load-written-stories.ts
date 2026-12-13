// Loads full English texts written from their sources (a JSON file like Lore-a-More-all-stories.json) onto
// the curated legends: for each entry with "written": true, its scenes become the story's scenes (one scene
// = one scene, ids s1, s2, …) and its "source" the story's source (kind "reference", the citation as the
// description, without the old link, *markdown italics* removed). Entries with "written": false are left
// alone. Stories are found by legend number, the same on dev and production (the file's codes are
// production's). Titles, covers, pictures, place and topics don't change (`legends:replaceText`).
//
// With --files it also rewrites stories/<code>/en.md and removes that story's de.md and ru.md, which
// translated the old summary; load those with scripts/story-languages.ts afterwards.
//
//   node scripts/load-written-stories.ts <file.json> --dry            # show what would change
//   node scripts/load-written-stories.ts <file.json> --files          # dev, and the language files
//   node scripts/load-written-stories.ts <file.json> --prod           # production
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatStoryFile, parseMeta } from '../src/storyFiles.ts'

type Entry = { code: string; number: string; title: string; source: string | null; written: boolean; scenes: { n: number; title?: string; text: string }[] }

const file = process.argv[2]
if (!file || file.startsWith('--')) {
  console.error('Usage: node scripts/load-written-stories.ts <file.json> [--dry] [--files] [--prod]')
  process.exit(1)
}
const prod = process.argv.includes('--prod')
const dry = process.argv.includes('--dry')
const files = process.argv.includes('--files')

function convex(fn: string, args: object): string {
  const result = spawnSync('npx', ['convex', 'run', fn, JSON.stringify(args), ...(prod ? ['--prod'] : [])], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`${fn} failed:\n${result.stderr}`)
  return result.stdout.trim()
}

const withoutItalics = (s: string) => s.replace(/\*([^*\n]+)\*/g, '$1').trim()
// The file was put together in batches; a batch heading ("# Batch 5 — France, …") sometimes ended up at the
// end of the scene before it. It isn't part of any story.
const withoutBatchHeadings = (s: string) => s.replace(/^# Batch\b.*$/gm, '').replace(/\n{3,}/g, '\n\n').trim()

// stories/<code>/ folders by legend number (their meta.json names it).
const ROOT = join(import.meta.dirname, '..', 'stories')
const folders = new Map<string, string>()
for (const code of readdirSync(ROOT)) {
  const meta = join(ROOT, code, 'meta.json')
  if (!existsSync(meta)) continue
  const importId = parseMeta(readFileSync(meta, 'utf8'), meta).importId
  if (importId) folders.set(importId, code)
}

const entries = JSON.parse(readFileSync(file, 'utf8')) as Entry[]
let done = 0
for (const entry of entries) {
  if (!entry.written) {
    console.log(`– ${entry.code} ${entry.title}: not written, left as it is`)
    continue
  }
  const importId = `legend-${entry.number.padStart(2, '0')}`
  const detail = withoutItalics(entry.source ?? '')
  if (!detail) throw new Error(`${entry.code}: no source`)
  if (detail.includes('*')) throw new Error(`${entry.code}: a * is left in the source: ${detail}`)
  const scenes = entry.scenes.map((s, i) => {
    if (s.n !== i + 1) throw new Error(`${entry.code}: scenes out of order`)
    return { id: `s${s.n}`, text: withoutBatchHeadings(s.text) }
  })
  if (dry) {
    console.log(`· ${importId} ${entry.title}: ${scenes.length} scenes; source: ${detail.slice(0, 70)}`)
    continue
  }
  const result = JSON.parse(convex('legends:replaceText', { importId, scenes, source: { kind: 'reference', detail } })) as { title: string; scenes: number }
  if (files) {
    const code = folders.get(importId)
    if (!code) throw new Error(`${importId}: no folder in stories/`)
    const titled = entry.scenes.map((s) => ({ sceneId: `s${s.n} ${s.title ?? ''}`.trim(), text: withoutBatchHeadings(s.text) }))
    // The scene's title is a note for people after its id (src/storyFiles.ts).
    writeFileSync(join(ROOT, code, 'en.md'), formatStoryFile({ title: result.title, scenes: titled }))
    for (const lang of ['de', 'ru']) rmSync(join(ROOT, code, `${lang}.md`), { force: true })
  }
  done++
  console.log(`✓ ${importId} ${result.title}: ${result.scenes} scenes${prod ? ' (production)' : ''}`)
}
console.log(`${dry ? 'Would load' : 'Loaded'} ${dry ? entries.filter((e) => e.written).length : done} stories.`)
