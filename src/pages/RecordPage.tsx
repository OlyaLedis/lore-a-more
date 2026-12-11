import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import { useBackLink } from '../backLink'
import { BackLink } from '../components/BackLink'
import { clock } from '../listen'
import { LANGUAGES, languageName, voiceText as t, type Locale, type VoiceKey } from '../i18n/voice'
import { storyPath } from '../storyLinks'

// S3: record yourself reading a story aloud, or upload a recording, and send it for review
// (convex/recordings.ts). The story's text sits in a scrolling panel above the controls, to read from.

const MAX_BYTES = 20 * 1024 * 1024
const MAX_SEC = 20 * 60

type Take = { blob: Blob; durationSec: number; url: string }

// Chrome and Firefox record WebM/Opus, Safari (and iPhones) MP4/AAC; the server accepts both.
function recorderType() {
  if (typeof MediaRecorder === 'undefined') return null
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

const TYPES_BY_EXTENSION: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' }

// A file's sound type, from the browser or else from its name.
function audioTypeOf(file: File) {
  if (file.type.startsWith('audio/') || file.type === 'video/mp4' || file.type === 'video/webm') return file.type
  return TYPES_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? null
}

// How long a sound file plays, read by the browser. WebM files often don't say until the end is sought.
function measureDuration(url: string) {
  return new Promise<number | null>((resolve) => {
    const audio = new Audio()
    audio.preload = 'metadata'
    const done = (value: number | null) => {
      audio.src = ''
      resolve(value)
    }
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration)) return done(audio.duration)
      audio.ondurationchange = () => Number.isFinite(audio.duration) && done(audio.duration)
      audio.currentTime = 1e9
    }
    audio.onerror = () => done(null)
    setTimeout(() => done(null), 8000)
    audio.src = url
  })
}

function defaultLanguage(): Locale {
  const lang = navigator.language.slice(0, 2)
  return lang === 'de' || lang === 'ru' ? lang : 'en'
}

export default function RecordPage() {
  const { id = '' } = useParams()
  const story = useQuery(api.stories.get, { id })
  const lastName = useQuery(api.recordings.lastNarratorName)
  const generateUploadUrl = useMutation(api.recordings.generateUploadUrl)
  const create = useMutation(api.recordings.create)
  const navigate = useNavigate()
  const back = useBackLink(story ? { to: storyPath(story), label: story.title } : null)

  const [tab, setTab] = useState<'record' | 'upload'>('record')
  const [take, setTake] = useState<Take | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [language, setLanguage] = useState<Locale>(defaultLanguage)
  const [visibility, setVisibility] = useState<'public' | 'link'>('public')
  const [consent, setConsent] = useState(false)
  const [child, setChild] = useState(false)
  const [parent, setParent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = { name: useId(), language: useId(), visibility: useId() }

  // The object URL of a discarded take is released.
  useEffect(() => () => {
    if (take) URL.revokeObjectURL(take.url)
  }, [take])

  if (story === undefined) return <p className="text-stone-500">{t('loading')}</p>
  if (story === null || story.status !== 'approved') return <p className="text-stone-500">{t('storyGone')}</p>

  const narrator = name ?? lastName ?? ''

  async function send() {
    setError(null)
    if (!take) return setError(t('needRecording'))
    if (!narrator.trim()) return setError(t('needName'))
    if (!consent) return setError(t('needConsent'))
    if (child && !parent) return setError(t('needParentConsent'))
    setBusy(true)
    try {
      const uploadUrl = await generateUploadUrl()
      const response = await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': take.blob.type || 'audio/webm' }, body: take.blob })
      if (!response.ok) throw new Error('upload failed')
      const { storageId } = (await response.json()) as { storageId: string }
      await create({
        storyId: story!._id,
        audioFileId: storageId as never,
        durationSec: take.durationSec,
        narratorName: narrator,
        language,
        visibility,
        consentGiven: consent,
        containsChildVoice: child,
        parentConsentGiven: child ? parent : undefined,
      })
      navigate('/recordings', { state: { sent: true } })
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : 'Something went wrong. Please try again.')
      setBusy(false)
    }
  }

  const tabClass = (on: boolean) =>
    `flex-1 border-b-2 px-3 py-2 text-center font-semibold ${on ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">{t('recordTitle')}</h1>
      <p className="mt-1 font-serif text-lg italic text-stone-600">{story.title}</p>
      <p className="mt-2 text-sm text-stone-500">{t('recordIntro')}</p>

      {/* The text to read from, scrolling on its own so the controls stay in reach. */}
      <section aria-label={t('storyText')} className="mt-5 max-h-[38dvh] overflow-y-auto rounded-2xl border border-stone-200 bg-white px-4 py-3">
        <div className="whitespace-pre-wrap font-serif text-lg leading-relaxed text-stone-800">
          {story.scenes.map((s) => s.text).filter(Boolean).join('\n\n')}
        </div>
      </section>

      <div role="tablist" className="mt-6 flex">
        <button type="button" role="tab" aria-selected={tab === 'record'} onClick={() => setTab('record')} className={tabClass(tab === 'record')}>
          {t('tabRecord')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'upload'} onClick={() => setTab('upload')} className={tabClass(tab === 'upload')}>
          {t('tabUpload')}
        </button>
      </div>
      <div className="mt-4">
        {tab === 'record' ? <Recorder take={take} onTake={setTake} /> : <Uploader take={take} onTake={setTake} />}
      </div>

      <div className="mt-8 space-y-5">
        <div>
          <label htmlFor={ids.name} className="font-medium text-stone-800">
            {t('narratorName')}
          </label>
          <input id={ids.name} value={narrator} maxLength={60} onChange={(e) => setName(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2" />
          <p className="mt-1 text-sm text-stone-500">{t('narratorHint')}</p>
        </div>
        <div>
          <label htmlFor={ids.language} className="font-medium text-stone-800">
            {t('language')}
          </label>
          <select id={ids.language} value={language} onChange={(e) => setLanguage(e.target.value as Locale)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2">
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend className="font-medium text-stone-800">{t('visibility')}</legend>
          {(['public', 'link'] as const).map((value) => (
            <label key={value} className="mt-2 flex cursor-pointer gap-3 rounded-lg border border-stone-200 bg-white p-3 has-[:checked]:border-stone-900">
              <input type="radio" name={ids.visibility} checked={visibility === value} onChange={() => setVisibility(value)} className="mt-1" />
              <span>
                <span className="block font-medium">{t(value === 'public' ? 'visibilityPublic' : 'visibilityLink')}</span>
                <span className="block text-sm text-stone-500">{t(value === 'public' ? 'visibilityPublicHint' : 'visibilityLinkHint')}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="space-y-3">
          <Check checked={consent} onChange={setConsent} text="consent" />
          <Check checked={child} onChange={(on) => { setChild(on); if (!on) setParent(false) }} text="childVoice" />
          {child && <Check checked={parent} onChange={setParent} text="parentConsent" className="ml-7" />}
        </div>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <button type="button" onClick={send} disabled={busy} className="w-full rounded-full bg-stone-900 px-6 py-3 text-lg font-semibold text-white hover:bg-stone-700 disabled:opacity-60 sm:w-auto">
          {busy ? t('sending') : t('sendForReview')}
        </button>
      </div>
    </div>
  )
}

function Check({ checked, onChange, text, className = '' }: { checked: boolean; onChange: (on: boolean) => void; text: VoiceKey; className?: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 ${className}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 shrink-0" />
      <span className="text-stone-700">{t(text)}</span>
    </label>
  )
}

// The take so far, with a player to listen back.
function TakePreview({ take }: { take: Take }) {
  return (
    <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3">
      <p className="text-sm font-medium text-stone-700">
        {t('playBack')} · {clock(take.durationSec)}
      </p>
      <audio src={take.url} controls className="mt-2 w-full" />
    </div>
  )
}

function Recorder({ take, onTake }: { take: Take | null; onTake: (take: Take | null) => void }) {
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [level, setLevel] = useState(0)
  const [problem, setProblem] = useState<VoiceKey | null>(null)
  const stopRef = useRef<() => void>(() => {})

  // Stops the microphone if the page closes mid-recording.
  useEffect(() => () => stopRef.current(), [])

  async function start() {
    setProblem(null)
    const type = recorderType()
    if (type === null || !navigator.mediaDevices?.getUserMedia) return setProblem('micUnavailable')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      return setProblem('micDenied')
    }
    onTake(null)
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)

    // The live level: loudness of the microphone, smoothed.
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    let frame = 0
    const tick = () => {
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const s of samples) sum += ((s - 128) / 128) ** 2
      setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4))
      frame = requestAnimationFrame(tick)
    }
    tick()

    const startedAt = Date.now()
    const timer = setInterval(() => {
      const sec = (Date.now() - startedAt) / 1000
      setElapsed(sec)
      if (sec >= MAX_SEC) {
        setProblem('maxLengthReached')
        stop()
      }
    }, 250)

    let stopped = false
    function stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      cancelAnimationFrame(frame)
      if (recorder.state !== 'inactive') recorder.stop()
      stream.getTracks().forEach((track) => track.stop())
      void context.close()
      setRecording(false)
      setLevel(0)
    }
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || type || 'audio/webm' })
      const durationSec = Math.min(MAX_SEC, (Date.now() - startedAt) / 1000)
      if (blob.size > 0) onTake({ blob, durationSec, url: URL.createObjectURL(blob) })
    }
    stopRef.current = stop
    recorder.start(1000)
    setElapsed(0)
    setRecording(true)
  }

  return (
    <div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => (recording ? stopRef.current() : void start())}
          aria-label={recording ? t('stopRecording') : take ? t('recordAgain') : t('startRecording')}
          className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-4 border-stone-200 bg-white hover:border-stone-300"
        >
          {recording ? <span className="h-7 w-7 rounded-md bg-stone-900" /> : <span className="h-10 w-10 rounded-full bg-red-600" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-stone-800" aria-live="polite">
            {recording ? `${t('recordingNow')} · ${clock(elapsed)}` : take ? t('recordAgain') : t('startRecording')}
          </p>
          {/* Live level: grows with the voice, so it's clear the microphone hears it. */}
          <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200">
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        </div>
      </div>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {t(problem)}
        </p>
      )}
      {take && !recording && <TakePreview take={take} />}
    </div>
  )
}

function Uploader({ take, onTake }: { take: Take | null; onTake: (take: Take | null) => void }) {
  const [problem, setProblem] = useState<VoiceKey | null>(null)
  const inputId = useId()

  async function choose(file: File | undefined) {
    setProblem(null)
    if (!file) return
    const type = audioTypeOf(file)
    if (!type) return setProblem('fileNotAudio')
    if (file.size > MAX_BYTES) return setProblem('fileTooBig')
    const url = URL.createObjectURL(file)
    const durationSec = await measureDuration(url)
    if (durationSec === null) {
      URL.revokeObjectURL(url)
      return setProblem('fileNotAudio')
    }
    if (durationSec > MAX_SEC) {
      URL.revokeObjectURL(url)
      return setProblem('fileTooLong')
    }
    onTake({ blob: file.type === type ? file : new Blob([file], { type }), durationSec, url })
  }

  return (
    <div>
      <label htmlFor={inputId} className="inline-flex cursor-pointer rounded-full border border-stone-300 bg-white px-5 py-2.5 font-semibold hover:border-stone-500">
        {t('chooseFile')}
      </label>
      <input id={inputId} type="file" accept="audio/*,.mp3,.m4a,.mp4,.wav,.webm" className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
      <p className="mt-2 text-sm text-stone-500">{t('fileHint')}</p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {t(problem)}
        </p>
      )}
      {take && <TakePreview take={take} />}
    </div>
  )
}
