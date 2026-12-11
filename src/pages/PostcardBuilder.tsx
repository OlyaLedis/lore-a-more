import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useEffect, useId, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { useBackLink } from '../backLink'
import { BackLink } from '../components/BackLink'
import { LOCALE, voiceText as t } from '../i18n/voice'
import { listenUrl } from '../listen'
import { canvasToBlob, drawBack, drawFront, drawMap, drawQr, HEIGHT, loadImage, makePdf, WIDTH } from '../postcard/draw'

// S7 and S8: make a postcard from an approved recording. Step 1 chooses the front (one of the story's
// pictures), step 2 writes the back (message, "I was here", map, and the QR code to the recording), with
// a live preview of either side; step 3 downloads the print-ready PDF (mailing it comes in Phase 3).

const MAX_MESSAGE = 300
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY as string | undefined
type Step = 'front' | 'back' | 'send'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// "2026-12-11" → "11 December 2026" (in the postcard's language).
const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE === 'en' ? 'en-GB' : LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })

export default function PostcardBuilder() {
  const { id = '' } = useParams()
  const recordingId = id as Id<'recordings'>
  const data = useQuery(api.postcards.builder, { recordingId: id })
  const save = useMutation(api.postcards.save)
  const generateUploadUrl = useMutation(api.postcards.generateUploadUrl)
  const attachFiles = useMutation(api.postcards.attachFiles)
  const back = useBackLink({ to: '/recordings', label: t('myRecordings') })

  const [step, setStep] = useState<Step>('front')
  const [chosen, setChosen] = useState<Id<'_storage'> | null>(null)
  const [message, setMessage] = useState('')
  const [place, setPlace] = useState<string | null>(null)
  const [date, setDate] = useState(today)
  const [showMap, setShowMap] = useState(true)
  const [side, setSide] = useState<'front' | 'back'>('front')
  const [postcardId, setPostcardId] = useState<Id<'postcards'> | null>(null)
  const [status, setStatus] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)

  // Loaded once: the chosen picture, the QR code, the map.
  const [picture, setPicture] = useState<HTMLImageElement | null>(null)
  const [qr, setQr] = useState<HTMLCanvasElement | null>(null)
  const [map, setMap] = useState<HTMLCanvasElement | null>(null)
  const frontCanvas = useRef<HTMLCanvasElement>(null)
  const backCanvas = useRef<HTMLCanvasElement>(null)
  const ids = { message: useId(), place: useId(), date: useId() }

  const front = chosen ?? (data?.pictures.length === 1 ? data.pictures[0].storageId : null)
  const pictureUrl = data?.pictures.find((p) => p.storageId === front)?.url
  // The story's place, shortened to its first part ("Eppstein" from "Burg Eppstein, Eppstein, …").
  const placeName = place ?? data?.story.place?.split(',')[0]?.trim() ?? ''

  useEffect(() => {
    if (!pictureUrl) return
    let live = true
    loadImage(pictureUrl).then((img) => live && setPicture(img), () => live && setError(t('postcardFailed')))
    return () => {
      live = false
    }
  }, [pictureUrl])
  const shareSlug = data?.recording.shareSlug
  useEffect(() => {
    if (shareSlug) void drawQr(listenUrl(shareSlug)).then(setQr)
  }, [shareSlug])
  const location = data?.story.location
  useEffect(() => {
    if (location) void drawMap(location, MAPTILER_KEY).then(setMap)
  }, [location])

  const footer = data?.illustrator ? t('postcardFooter', { name: data.illustrator.name }) : t('postcardFooterNoName')
  const wasHere = placeName.trim() ? t('wasHereLine', { place: placeName.trim(), date: longDate(date) }) : t('wasHereDateOnly', { date: longDate(date) })

  // Redraw the preview whenever something on the card changes.
  useEffect(() => {
    if (picture && frontCanvas.current) drawFront(frontCanvas.current, picture)
  }, [picture, step, side])
  useEffect(() => {
    if (!qr || !backCanvas.current) return
    drawBack(backCanvas.current, { message, wasHere, map: showMap ? map : null, mapCredit: t('mapCredit'), qr, scanCaption: t('scanToHear'), footer })
  }, [qr, message, wasHere, showMap, map, footer, step, side])

  if (data === undefined) return <p className="text-stone-500">{t('loading')}</p>
  if (data === null) {
    return (
      <div>
        <BackLink back={back} />
        <p className="mt-6 text-stone-600">{t('noLongerAvailable')}</p>
      </div>
    )
  }

  async function upload(blob: Blob) {
    const url = await generateUploadUrl()
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob })
    if (!response.ok) throw new Error('upload failed')
    return ((await response.json()) as { storageId: Id<'_storage'> }).storageId
  }

  async function download() {
    if (!front || !frontCanvas.current || !backCanvas.current) return
    setStatus('busy')
    setError(null)
    try {
      const id = await save({ postcardId: postcardId ?? undefined, recordingId, illustrationId: front, message, placeName, visitDate: date, showMap })
      setPostcardId(id)
      const [frontPng, backPng] = await Promise.all([canvasToBlob(frontCanvas.current), canvasToBlob(backCanvas.current)])
      const pdf = await makePdf(frontPng, backPng, data!.story.title)
      // The download first, so the reader isn't kept waiting; the stored copies follow.
      const a = document.createElement('a')
      a.href = URL.createObjectURL(pdf)
      a.download = `postcard-${data!.story.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      const [f, b, p] = await Promise.all([upload(frontPng), upload(backPng), upload(pdf)])
      await attachFiles({ postcardId: id, front: f, back: b, pdf: p })
      setStatus('done')
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : t('postcardFailed'))
      setStatus('idle')
    }
  }

  const stepClass = (s: Step) => `text-sm font-semibold ${step === s ? 'text-stone-900' : 'text-stone-400'}`
  const primary = 'rounded-full bg-stone-900 px-6 py-3 font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
  const secondary = 'rounded-full border border-stone-300 bg-white px-6 py-3 font-semibold hover:border-stone-500'

  // Both sides are always drawn (the hidden one off screen), so the PDF can be made from either step.
  const preview = (
    <div className="mt-6">
      <div className="relative overflow-hidden rounded-lg shadow-[0_1px_8px_rgba(0,0,0,0.12)]" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
        <canvas ref={frontCanvas} role="img" aria-label={t('previewFront')} className={`absolute inset-0 h-full w-full ${side === 'front' ? '' : 'invisible'}`} />
        <canvas ref={backCanvas} role="img" aria-label={t('previewBack')} className={`absolute inset-0 h-full w-full ${side === 'back' ? '' : 'invisible'}`} />
      </div>
      <button type="button" onClick={() => setSide(side === 'front' ? 'back' : 'front')} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-stone-700 hover:underline">
        <span aria-hidden>⟲</span> {side === 'front' ? t('showBack') : t('showFront')}
      </button>
    </div>
  )

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">{t('postcardTitle')}</h1>
      <p className="mt-1 font-serif text-lg italic text-stone-600">{data.story.title}</p>
      <ol className="mt-4 flex gap-4">
        <li className={stepClass('front')}>{t('stepFront')}</li>
        <li className={stepClass('back')}>{t('stepBack')}</li>
        <li className={stepClass('send')}>{t('stepSend')}</li>
      </ol>

      {data.pictures.length === 0 ? (
        <p className="mt-6 text-stone-600">{t('noPictures')}</p>
      ) : (
        <>
          {step === 'front' && (
            <section className="mt-6">
              <p className="text-stone-700">{t('chooseFront')}</p>
              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {data.pictures.map((p) => (
                  <button
                    key={p.storageId}
                    type="button"
                    onClick={() => {
                      setChosen(p.storageId)
                      setSide('front')
                    }}
                    aria-pressed={front === p.storageId}
                    aria-label={p.alt}
                    className={`aspect-square overflow-hidden rounded-xl border-2 bg-white ${front === p.storageId ? 'border-stone-900' : 'border-transparent hover:border-stone-300'}`}
                  >
                    <img src={p.url} alt="" className="h-full w-full object-contain mix-blend-multiply" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {step === 'back' && (
            <section className="mt-6 space-y-4">
              <div>
                <label htmlFor={ids.message} className="font-medium text-stone-800">
                  {t('postcardMessage')}
                </label>
                <textarea id={ids.message} value={message} maxLength={MAX_MESSAGE} rows={4} onChange={(e) => setMessage(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-serif text-lg" />
                <p className="mt-1 text-right text-sm text-stone-500" aria-live="polite">
                  {t('charactersLeft', { count: MAX_MESSAGE - message.length })}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                <div>
                  <label htmlFor={ids.place} className="font-medium text-stone-800">
                    {t('wasHerePlace')}
                  </label>
                  <input id={ids.place} value={placeName} maxLength={100} onChange={(e) => setPlace(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
                </div>
                <div>
                  <label htmlFor={ids.date} className="font-medium text-stone-800">
                    {t('wasHereDate')}
                  </label>
                  <input id={ids.date} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
                </div>
              </div>
              {data.story.location && (
                <label className="flex cursor-pointer items-center gap-3">
                  <input type="checkbox" checked={showMap} onChange={(e) => setShowMap(e.target.checked)} className="h-4 w-4" />
                  <span className="text-stone-700">{t('showMap')}</span>
                </label>
              )}
              <p className="text-sm text-stone-500">{t('qrNote')}</p>
            </section>
          )}

          {step === 'send' && (
            <section className="mt-6 space-y-3">
              <h2 className="text-xl font-semibold text-stone-700">{t('howToSend')}</h2>
              <button type="button" onClick={() => void download()} disabled={status === 'busy' || !picture || !qr} className="block w-full rounded-2xl border-2 border-stone-900 bg-white p-5 text-left hover:bg-stone-50 disabled:opacity-60">
                <span className="block text-lg font-semibold text-stone-900">{status === 'busy' ? t('preparing') : t('downloadPdf')}</span>
                <span className="mt-1 block text-sm text-stone-600">{t('downloadPdfHint')}</span>
              </button>
              {status === 'done' && (
                <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-emerald-900">
                  {t('downloaded')}
                </p>
              )}
              <div aria-disabled className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-left opacity-70">
                <span className="block text-lg font-semibold text-stone-700">
                  {t('mailPostcard')} <span className="ml-1 rounded bg-yellow-200 px-1.5 py-0.5 text-xs font-bold text-yellow-900">{t('testMode')}</span>
                </span>
                <span className="mt-1 block text-sm text-stone-600">{t('mailSoon')}</span>
              </div>
            </section>
          )}

          {error && (
            <p role="alert" className="mt-4 text-red-700">
              {error}
            </p>
          )}

          {preview}

          <div className="mt-6 flex gap-3">
            {step !== 'front' && (
              <button type="button" onClick={() => setStep(step === 'send' ? 'back' : 'front')} className={secondary}>
                {t('previous')}
              </button>
            )}
            {step !== 'send' && (
              <button
                type="button"
                disabled={!front}
                onClick={() => {
                  setStep(step === 'front' ? 'back' : 'send')
                  if (step === 'front') setSide('back')
                }}
                className={primary}
              >
                {t('next')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
