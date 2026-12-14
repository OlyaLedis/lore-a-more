// Makes the curated legends' pictures and card tiles on production the same as on dev: each scene's
// pictures (with descriptions, credits and animations), each legend's own cover, and the placeholder tiles
// that stories without a picture borrow from another story (`covers:fillPlaceholders` on dev). Texts are
// never touched. Pictures production already has (same description, credit and animation) are reused, so
// only new files are uploaded; files no longer used on production are deleted (`legends:copyPictures`).
//
//   node scripts/copy-pictures.ts --dry     # only shows what would change
//   node scripts/copy-pictures.ts           # copies dev → production
import { spawnSync } from 'node:child_process'

const dry = process.argv.includes('--dry')

type Pic = { storageId: string; alt: string; credit?: string; video?: string; videoLabel?: string; videoLoop?: boolean; size?: number; url: string | null; videoUrl: string | null }
type Scene = { id: string; text: string; illustrations: Pic[] }
type Cover =
  | { kind: 'image'; storageId: string; alt: string; credit?: string; placeholder?: boolean; scale: number; x: number; y: number; url: string | null }
  | { kind: 'colors' }
  | null
type Legend = { importId: string; title: string; scenes: Scene[]; cover: Cover }

function convex(fn: string, args: object, prod: boolean): string {
  const result = spawnSync('npx', ['convex', 'run', fn, JSON.stringify(args), ...(prod ? ['--prod'] : [])], {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  })
  if (result.status !== 0) throw new Error(`${fn}${prod ? ' (production)' : ''} failed:\n${result.stderr}`)
  return result.stdout.trim()
}
const state = (prod: boolean) => JSON.parse(convex('legends:pictureState', {}, prod)) as Legend[]

const picKey = (p: Pic) => JSON.stringify([p.alt, p.credit ?? null, Boolean(p.video), p.videoLabel ?? null, p.videoLoop ?? null, p.size ?? null])
const scenesKey = (scenes: Scene[]) => JSON.stringify(scenes.map((s) => [s.id, s.illustrations.map(picKey)]))
const ownCover = (c: Cover) => (c && c.kind === 'image' && !c.placeholder ? c : null)
const coverKey = (c: Cover) =>
  !c ? 'none' : c.kind === 'colors' ? 'colors' : JSON.stringify([c.alt, c.credit ?? null, Boolean(c.placeholder), c.scale, c.x, c.y])
// The file a story's card shows (cardCoverOf): its own cover, else its first picture.
const tileOf = (l: Legend) => ownCover(l.cover)?.storageId ?? l.scenes.flatMap((s) => s.illustrations)[0]?.storageId ?? null

async function upload(url: string | null, what: string): Promise<string> {
  if (!url) throw new Error(`${what}: no download link on dev`)
  const file = await fetch(url)
  if (!file.ok) throw new Error(`${what}: download failed (${file.status})`)
  const type = file.headers.get('content-type') ?? 'application/octet-stream'
  const target = JSON.parse(convex('legends:pictureUploadUrl', {}, true)) as string
  const sent = await fetch(target, { method: 'POST', headers: { 'Content-Type': type }, body: Buffer.from(await file.arrayBuffer()) })
  if (!sent.ok) throw new Error(`${what}: upload failed (${sent.status})`)
  return ((await sent.json()) as { storageId: string }).storageId
}

const dev = state(false)
let prod = state(true)
const prodById = new Map(prod.map((l) => [l.importId, l]))

// 1. Scene pictures and own covers.
let changed = 0
for (const d of dev) {
  const p = prodById.get(d.importId)
  if (!p) {
    console.log(`– ${d.importId} ${d.title}: not on production, skipped`)
    continue
  }
  const scenesDiffer = scenesKey(d.scenes) !== scenesKey(p.scenes)
  const devOwn = ownCover(d.cover)
  const coverDiffers = devOwn ? coverKey(devOwn) !== coverKey(ownCover(p.cover)) : false
  if (!scenesDiffer && !coverDiffers) continue
  changed++
  const count = (l: Legend) => l.scenes.reduce((n, s) => n + s.illustrations.length, 0)
  console.log(
    `${dry ? '·' : '✓'} ${d.importId} ${d.title}: ${scenesDiffer ? `pictures ${count(p)} → ${count(d)}` : 'pictures same'}${coverDiffers ? ', own cover' : ''}`,
  )
  if (dry) continue

  // Reuse production's files for pictures it already has.
  const existing = new Map(p.scenes.flatMap((s) => s.illustrations).map((i) => [picKey(i), i]))
  const mapped = new Map<string, string>() // dev storageId → production storageId
  const scenes = []
  for (const s of d.scenes) {
    const illustrations = []
    for (const i of s.illustrations) {
      const same = existing.get(picKey(i))
      const storageId = same?.storageId ?? (await upload(i.url, `${d.importId} ${s.id} picture`))
      const video = i.video ? (same?.video ?? (await upload(i.videoUrl, `${d.importId} ${s.id} animation`))) : undefined
      mapped.set(i.storageId, storageId)
      illustrations.push({ storageId, alt: i.alt, ...(i.credit && { credit: i.credit }), ...(video && { video }), ...(i.videoLabel && { videoLabel: i.videoLabel }), ...(i.videoLoop && { videoLoop: true }), ...(i.size !== undefined && { size: i.size }) })
    }
    scenes.push({ id: s.id, text: s.text, illustrations })
  }
  let cover: object | undefined
  if (devOwn && coverDiffers) {
    const prodOwn = ownCover(p.cover)
    const storageId =
      mapped.get(devOwn.storageId) ?? (prodOwn && prodOwn.alt === devOwn.alt ? prodOwn.storageId : await upload(devOwn.url, `${d.importId} cover`))
    const { url: _url, ...rest } = devOwn
    cover = { ...rest, storageId }
  }
  convex('legends:copyPictures', { importId: d.importId, ...(scenesDiffer && { scenes }), ...(cover && { cover }) }, true)
}

// 2. Placeholder tiles: the same borrowed tile as on dev, by the story it comes from.
if (!dry) {
  prod = state(true)
  prodById.clear()
  for (const l of prod) prodById.set(l.importId, l)
}
const devByTile = new Map(dev.filter((l) => tileOf(l)).map((l) => [tileOf(l)!, l]))
// Tiles whose file no legend on production has (a story only on dev, or a cover since replaced) are
// uploaded once each and shared, as on dev.
const uploadedTiles = new Map<string, string>()
// Already copied on an earlier run: a story sharing the file has a placeholder with the same settings.
for (const d of dev) {
  if (!d.cover || d.cover.kind !== 'image' || !d.cover.placeholder || devByTile.has(d.cover.storageId)) continue
  const p = prodById.get(d.importId)?.cover
  if (p && p.kind === 'image' && p.placeholder && coverKey(p) === coverKey(d.cover) && !uploadedTiles.has(d.cover.storageId)) {
    uploadedTiles.set(d.cover.storageId, p.storageId)
  }
}
let tiles = 0
for (const d of dev) {
  if (!d.cover || d.cover.kind !== 'image' || !d.cover.placeholder) continue
  const p = prodById.get(d.importId)
  if (!p) continue
  const source = devByTile.get(d.cover.storageId)
  const target = source && prodById.get(source.importId)
  let tile = target ? tileOf(target) : null
  const from = source && tile ? `${source.importId} ${source.title}` : 'its own copy of the file'
  const has = p.cover && p.cover.kind === 'image' && p.cover.placeholder ? p.cover : null
  if (has && coverKey(has) === coverKey(d.cover) && has.storageId === (tile ?? uploadedTiles.get(d.cover.storageId))) continue
  tiles++
  if (dry) {
    console.log(`· ${d.importId} ${d.title}: tile from ${from}`)
    continue
  }
  if (!tile) {
    tile = uploadedTiles.get(d.cover.storageId) ?? (await upload(d.cover.url, `${d.importId} tile`))
    uploadedTiles.set(d.cover.storageId, tile)
  }
  const { url: _url, ...rest } = d.cover
  convex('legends:copyPictures', { importId: d.importId, cover: { ...rest, storageId: tile } }, true)
  console.log(`✓ ${d.importId} ${d.title}: tile from ${from}`)
}
console.log(`${dry ? 'Would change' : 'Changed'}: ${changed} legends' pictures, ${tiles} tiles.`)
