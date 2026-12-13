// A story in three languages, as files: stories/<code>/meta.json, ru.md, de.md, en.md (format in
// src/storyFiles.ts, translation rules in TRANSLATION.md). Nothing here translates: translations are
// written by hand (or by Claude in the terminal, on request) and read before they're loaded.
//
//   node scripts/story-languages.ts export SP-HB8KC6            # the story's text from the app → stories/SP-HB8KC6/<language>.md
//   node scripts/story-languages.ts export --all               # every published story (files already there are kept)
//   node scripts/story-languages.ts check                        # read every folder and report problems; loads nothing
//   node scripts/story-languages.ts import                       # load every folder into the dev deployment
//   node scripts/story-languages.ts import SP-HB8KC6 [--prod]    # just that story; --prod for production
//
// `export` never overwrites a file. `import` replaces what the app had for that story (a removed file's
// language goes too).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FILE_LANGUAGES, formatStoryFile, parseMeta, parseStoryFile, type StoryFile, type StoryFileLanguage } from '../src/storyFiles.ts'

const ROOT = join(import.meta.dirname, '..', 'stories')
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const all = process.argv.includes('--all')
const prod = process.argv.includes('--prod')
const [command, ...codes] = args

function convex(fn: string, fnArgs: object): string {
  const result = spawnSync('npx', ['convex', 'run', fn, JSON.stringify(fnArgs), ...(prod ? ['--prod'] : [])], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`${fn} failed:\n${result.stderr}`)
  return result.stdout.trim()
}

function readFolder(code: string) {
  const dir = join(ROOT, code)
  const metaPath = join(dir, 'meta.json')
  if (!existsSync(metaPath)) throw new Error(`${code}: no meta.json.`)
  const meta = parseMeta(readFileSync(metaPath, 'utf8'), `${code}/meta.json`)
  const versions: (StoryFile & { language: StoryFileLanguage })[] = []
  for (const language of FILE_LANGUAGES) {
    const path = join(dir, `${language}.md`)
    if (existsSync(path)) versions.push({ language, ...parseStoryFile(readFileSync(path, 'utf8'), `${code}/${language}.md`) })
  }
  if (!versions.some((v) => v.language === meta.original)) throw new Error(`${code}: meta.json says the original is ${meta.original}, but there's no ${meta.original}.md.`)
  // Every version has the same scenes as the original.
  const ids = (v: StoryFile) => v.scenes.map((s) => s.sceneId).join(' ')
  const original = versions.find((v) => v.language === meta.original)!
  for (const v of versions) {
    if (ids(v) !== ids(original)) throw new Error(`${code}/${v.language}.md has scenes ${ids(v)}; ${meta.original}.md has ${ids(original)}.`)
    const inserts = (f: StoryFile) => f.scenes.map((s) => (s.text.match(/\{\{[a-z0-9-]+\}\}/g) ?? []).join(',')).join('|')
    if (inserts(v) !== inserts(original)) throw new Error(`${code}/${v.language}.md: its {{inserts}} aren't the same as in ${meta.original}.md, scene by scene.`)
  }
  return { meta, versions }
}

const folders = () =>
  existsSync(ROOT)
    ? readdirSync(ROOT, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : []

type Exported = { code: string | null; importId: string | null; title: string; originalLanguage: StoryFileLanguage; scenes: { id: string; text: string }[] }

if (command === 'export') {
  if (!codes.length && !all) throw new Error('Give a story code, or --all: node scripts/story-languages.ts export SP-XXXXXX')
  const stories = JSON.parse(convex('translations:forExport', {})) as Exported[]
  const wanted = all ? stories.filter((s) => s.code) : codes.map((c) => stories.find((s) => s.code === c.toUpperCase()) ?? c)
  for (const story of wanted) {
    if (typeof story === 'string') throw new Error(`${story}: no published story with this code.`)
    const code = story.code!
    const language = story.originalLanguage
    const dir = join(ROOT, code)
    mkdirSync(dir, { recursive: true })
    const mdPath = join(dir, `${language}.md`)
    if (existsSync(mdPath)) console.log(`${code}/${language}.md is already there; left as it is.`)
    else {
      const file = formatStoryFile({ title: story.title, scenes: story.scenes.filter((s) => s.text.trim()).map((s) => ({ sceneId: s.id, text: s.text.trim() })) })
      writeFileSync(mdPath, file)
      console.log(`Wrote ${code}/${language}.md`)
    }
    const metaPath = join(dir, 'meta.json')
    if (!existsSync(metaPath)) {
      const meta = { original: language, title: story.title, ...(story.importId ? { importId: story.importId } : {}) }
      writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`)
      console.log(`Wrote ${code}/meta.json (original: ${language})`)
    }
  }
} else if (command === 'check' || command === 'import') {
  const list = codes.length ? codes.map((c) => c.toUpperCase()) : folders()
  if (!list.length) console.log('No story folders in stories/.')
  let failed = 0
  for (const code of list) {
    try {
      const { meta, versions } = readFolder(code)
      const missing = FILE_LANGUAGES.filter((l) => !versions.some((v) => v.language === l))
      const note = missing.length ? ` (not translated yet: ${missing.join(', ')})` : ''
      if (command === 'check') {
        console.log(`✓ ${code}: ${versions.map((v) => v.language).join(', ')}, original ${meta.original}${note}`)
        continue
      }
      const result = JSON.parse(
        convex('translations:importStory', { code, importId: meta.importId, original: meta.original, versions: versions.map(({ language, title, scenes }) => ({ language, title, scenes })) }),
      ) as { title: string; languages: string[] }
      console.log(`✓ ${code} ${result.title}: loaded ${result.languages.join(', ')}${note}${prod ? ' (production)' : ''}`)
    } catch (err) {
      failed++
      console.error(`✗ ${(err as Error).message}`)
    }
  }
  if (failed) process.exit(1)
} else {
  console.error('Usage: node scripts/story-languages.ts export <code> | check [<code>…] | import [<code>…] [--prod]')
  process.exit(1)
}
