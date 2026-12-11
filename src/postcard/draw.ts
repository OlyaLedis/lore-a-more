// Draws a postcard's print files in the browser (voice-postcards-spec.md, section 3): A6 landscape,
// 148 × 105 mm, with 3 mm bleed on each side, at 300 dpi. Text and the QR code stay at least 5 mm inside
// the trim edge. The same drawings show as the builder's live preview, so what you see is what prints.
import { PDFDocument } from 'pdf-lib'
import QRCode from 'qrcode'

const DPI = 300
const mm = (n: number) => Math.round((n * DPI) / 25.4)
export const TRIM_MM = { width: 148, height: 105 }
export const BLEED_MM = 3
export const WIDTH = mm(TRIM_MM.width + 2 * BLEED_MM) // 1819 px
export const HEIGHT = mm(TRIM_MM.height + 2 * BLEED_MM) // 1311 px
// Bleed plus 5 mm: nothing important goes closer to the edge than this.
const SAFE = mm(BLEED_MM + 5)
// At least 2 × 2 cm, with its white quiet zone, so it scans after printing.
const QR_SIZE = mm(26)

const SERIF = 'ui-serif, Georgia, Cambria, "Times New Roman", serif'
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
const INK = '#1c1917'
const QUIET = '#57534e'

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    // Stored pictures and map tiles allow this, so the canvas can still be saved as a file.
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Couldn't load ${url}`))
    img.src = url
  })
}

function blank(canvas: HTMLCanvasElement) {
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  return ctx
}

// The front: the story's picture, whole, on white paper (the drawings are on white paper too), within the
// safe area so nothing of it is cut off.
export function drawFront(canvas: HTMLCanvasElement, picture: HTMLImageElement) {
  const ctx = blank(canvas)
  const boxW = WIDTH - 2 * SAFE
  const boxH = HEIGHT - 2 * SAFE
  const scale = Math.min(boxW / picture.naturalWidth, boxH / picture.naturalHeight)
  const w = picture.naturalWidth * scale
  const h = picture.naturalHeight * scale
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
}

// Words wrapped to a width, at most `maxLines` lines (the last one ends with … if cut).
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number) {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width <= width || !line) line = next
      else {
        lines.push(line)
        line = word
      }
    }
    lines.push(line)
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s*\S*$/, '')}…`
    return kept
  }
  return lines
}

export type BackContent = {
  message: string
  // "I was here: Eppstein, 11 December 2026"
  wasHere: string
  map: HTMLCanvasElement | null
  mapCredit: string
  qr: HTMLCanvasElement
  scanCaption: string
  footer: string
}

// The back, as a classic postcard: the message on the left; on the right the small map where a stamp would
// be, and the QR code below it; a quiet credit line at the bottom left.
export function drawBack(canvas: HTMLCanvasElement, c: BackContent) {
  const ctx = blank(canvas)
  const divider = Math.round(WIDTH * 0.56)
  const leftW = divider - SAFE - mm(5)
  const rightX = divider + mm(5)
  const rightW = WIDTH - SAFE - rightX

  ctx.strokeStyle = '#d6d3d1'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(divider, SAFE + mm(4))
  ctx.lineTo(divider, HEIGHT - SAFE - mm(4))
  ctx.stroke()

  // Message.
  ctx.fillStyle = INK
  ctx.textBaseline = 'top'
  ctx.font = `${mm(4.6)}px ${SERIF}`
  const lineHeight = mm(6.6)
  const footerY = HEIGHT - SAFE - mm(2.6)
  // I was here: up to two lines, sitting just above the credit.
  ctx.font = `italic ${mm(3.8)}px ${SERIF}`
  const wasHereLines = wrap(ctx, c.wasHere, leftW, 2)
  const wasHereLineHeight = mm(5.2)
  const wasHereY = footerY - mm(4.5) - wasHereLines.length * wasHereLineHeight
  wasHereLines.forEach((line, i) => ctx.fillText(line, SAFE, wasHereY + i * wasHereLineHeight))

  ctx.font = `${mm(4.6)}px ${SERIF}`
  const maxLines = Math.floor((wasHereY - mm(4) - SAFE) / lineHeight)
  wrap(ctx, c.message, leftW, maxLines).forEach((line, i) => ctx.fillText(line, SAFE, SAFE + i * lineHeight))

  // Credit.
  ctx.font = `${mm(2.3)}px ${SANS}`
  ctx.fillStyle = QUIET
  ctx.fillText(wrap(ctx, c.footer, leftW, 1)[0] ?? '', SAFE, footerY)

  // QR code at the bottom right, its caption under it.
  const captionY = HEIGHT - SAFE - mm(3)
  const qrY = captionY - mm(1.5) - QR_SIZE
  const qrX = WIDTH - SAFE - QR_SIZE
  ctx.drawImage(c.qr, qrX, qrY, QR_SIZE, QR_SIZE)
  ctx.font = `${mm(2.6)}px ${SANS}`
  ctx.fillStyle = INK
  ctx.textAlign = 'center'
  ctx.fillText(c.scanCaption, qrX + QR_SIZE / 2, captionY)
  ctx.textAlign = 'left'

  // The map, top right, above the QR code.
  if (c.map) {
    const mapH = Math.min(mm(34), qrY - mm(9) - SAFE)
    const mapW = rightW
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(rightX, SAFE, mapW, mapH, mm(2))
    ctx.clip()
    const scale = Math.max(mapW / c.map.width, mapH / c.map.height)
    const w = c.map.width * scale
    const h = c.map.height * scale
    ctx.drawImage(c.map, rightX + (mapW - w) / 2, SAFE + (mapH - h) / 2, w, h)
    ctx.restore()
    ctx.strokeStyle = '#d6d3d1'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(rightX, SAFE, mapW, mapH, mm(2))
    ctx.stroke()
    ctx.font = `${mm(1.8)}px ${SANS}`
    ctx.fillStyle = QUIET
    ctx.textAlign = 'right'
    ctx.fillText(c.mapCredit, rightX + mapW, SAFE + mapH + mm(1.2))
    ctx.textAlign = 'left'
  }
}

// The QR code: black on white with its quiet zone, a little error correction for ink and creases.
export async function drawQr(url: string) {
  const canvas = document.createElement('canvas')
  await QRCode.toCanvas(canvas, url, { width: QR_SIZE, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
  return canvas
}

// A small map around a place, stitched from MapTiler's map tiles (its ready-made map images aren't on
// our plan), with a dot at the place. null if the tiles can't be loaded; the postcard then has no map.
export async function drawMap(at: { lat: number; lng: number }, key: string | undefined, style = 'dataviz-light') {
  if (!key) return null
  const width = mm(60)
  const height = mm(36)
  const zoom = 12
  // World pixels at this zoom for 256-pixel tiles; tiles are fetched at @2x and drawn at twice the size.
  const size = 256 * 2 ** zoom
  const x = ((at.lng + 180) / 360) * size
  const sin = Math.sin((at.lat * Math.PI) / 180)
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
  const half = { w: width / 4, h: height / 4 } // in world pixels (drawn ×2)
  const left = x - half.w
  const top = y - half.h
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f3f1ee'
  ctx.fillRect(0, 0, width, height)
  const tiles = []
  for (let tx = Math.floor(left / 256); tx <= Math.floor((x + half.w) / 256); tx++) {
    for (let ty = Math.floor(top / 256); ty <= Math.floor((y + half.h) / 256); ty++) {
      const url = `https://api.maptiler.com/maps/${style}/256/${zoom}/${tx}/${ty}@2x.png?key=${key}`
      tiles.push(loadImage(url).then((img) => ctx.drawImage(img, (tx * 256 - left) * 2, (ty * 256 - top) * 2, 512, 512)))
    }
  }
  try {
    await Promise.all(tiles)
  } catch {
    return null
  }
  ctx.fillStyle = '#c2410c'
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = mm(0.6)
  ctx.beginPath()
  ctx.arc(width / 2, height / 2, mm(1.6), 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  return canvas
}

export function canvasToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the picture'))), 'image/png'))
}

// The two-page PDF: front, then back, each page the full size with bleed, with the trim and bleed boxes
// marked for printers.
export async function makePdf(front: Blob, back: Blob, title: string) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(title)
  pdf.setCreator('Lore-a-More')
  const pt = (n: number) => (n * 72) / 25.4
  const w = pt(TRIM_MM.width + 2 * BLEED_MM)
  const h = pt(TRIM_MM.height + 2 * BLEED_MM)
  for (const blob of [front, back]) {
    const image = await pdf.embedPng(await blob.arrayBuffer())
    const page = pdf.addPage([w, h])
    page.drawImage(image, { x: 0, y: 0, width: w, height: h })
    page.setBleedBox(0, 0, w, h)
    page.setTrimBox(pt(BLEED_MM), pt(BLEED_MM), pt(TRIM_MM.width), pt(TRIM_MM.height))
  }
  return new Blob([(await pdf.save()) as BlobPart], { type: 'application/pdf' })
}
