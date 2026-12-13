import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { readingScenes } from '../../convex/readingScenes'
import { useBackLink } from '../backLink'
import { AudioPlayer } from '../components/AudioPlayer'
import { BackLink } from '../components/BackLink'
import { TrashIcon } from '../components/Icons'
import { LANGUAGES, languageName, voiceText as t, type Locale, type VoiceKey } from '../i18n/voice'
import { clock } from '../listen'
import { storyPath } from '../storyLinks'
import { speechBounds } from '../trimSilence'

// S3: record a story scene by scene, or upload one file and mark its scenes; then send it for review
// (convex/recordings.ts). Each scene shows its picture and text, a big record button, play back and
// Re-record, with dots for the scenes done. Clips are saved as they're made, in a draft the person can
// come back to (My recordings). "Send for review" works once every scene has a clip (or every scene of
// the uploaded file is marked).

const MAX_BYTES = 20 * 1024 * 1024
const MAX_SEC = 20 * 60
const TYPES_BY_EXTENSION: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm' }

// Chrome and Firefox record WebM/Opus, Safari (and iPhones) MP4/AAC; the server accepts both.
function recorderType() {
  if (typeof MediaRecorder === 'undefined') return null
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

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

function errorText(err: unknown) {
  return err instanceof ConvexError ? String(err.data) : 'Something went wrong. Please try again.'
}

type Step = 'scenes' | 'upload' | 'mark' | 'send' | 'sent'

export default function RecordPage() {
  const { id = '' } = useParams()
  const story = useQuery(api.stories.get, { id })
  const draft = useQuery(api.recordings.draftFor, story?.status === 'approved' ? { storyId: story._id } : 'skip')
  const back = useBackLink(story ? { to: storyPath(story), label: story.title } : null)
  const [step, setStep] = useState<Step>('scenes')
  const [current, setCurrent] = useState(0)

  if (story === undefined || (story?.status === 'approved' && draft === undefined)) return <p className="text-stone-500">{t('loading')}</p>
  if (story === null || story.status !== 'approved') return <p className="text-stone-500">{t('storyGone')}</p>

  const scenes = readingScenes(story.scenes)
  const done = new Set((draft?.clips ?? []).map((c) => c.sceneIndex))
  const usingUpload = Boolean(draft?.upload)
  const missing = usingUpload ? (draft?.upload?.sceneStarts ? 0 : scenes.length) : scenes.filter((s) => !done.has(s.sceneIndex)).length

  const tabClass = (on: boolean) =>
    `flex-1 border-b-2 px-3 py-2 text-center font-semibold ${on ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">{t('recordTitle')}</h1>
      <p className="mt-1 font-serif text-lg italic text-stone-600">{story.title}</p>

      {step !== 'send' && step !== 'sent' && (
        <div role="tablist" className="mt-5 flex">
          <button type="button" role="tab" aria-selected={step === 'scenes'} onClick={() => setStep('scenes')} className={tabClass(step === 'scenes')}>
            {t('tabScenes')}
          </button>
          <button type="button" role="tab" aria-selected={step === 'upload' || step === 'mark'} onClick={() => setStep('upload')} className={tabClass(step === 'upload' || step === 'mark')}>
            {t('tabUpload')}
          </button>
        </div>
      )}

      {step === 'scenes' && (
        <SceneRecorder
          storyId={story._id}
          scenes={scenes}
          clips={draft?.clips ?? []}
          current={Math.min(current, scenes.length - 1)}
          onGo={setCurrent}
          replacesUpload={usingUpload}
          onFinish={() => setStep('send')}
        />
      )}
      {step === 'upload' && (
        <Uploader storyId={story._id} draft={draft ?? null} clipCount={done.size} onUploaded={() => setStep('mark')} onMark={() => setStep('mark')} onSend={() => setStep('send')} />
      )}
      {step === 'mark' && draft?.upload?.url && (
        <SceneMarker recordingId={draft._id} url={draft.upload.url} scenes={scenes} onDone={() => setStep('send')} />
      )}
      {draft && step !== 'send' && step !== 'sent' && (
        <DeleteDraft
          recordingId={draft._id}
          onDeleted={() => {
            setStep('scenes')
            setCurrent(0)
          }}
        />
      )}
      {step === 'send' && (
        <SendForm
          recordingId={draft?._id ?? null}
          missing={missing}
          usingUpload={usingUpload}
          onBack={() => setStep(usingUpload ? 'upload' : 'scenes')}
          onSent={() => setStep('sent')}
        />
      )}
      {step === 'sent' && <SentScreen storyLink={storyPath(story)} />}
    </div>
  )
}

type Scene = ReturnType<typeof readingScenes<{ url: string | null; alt: string }>>[number]
type Clip = { sceneIndex: number; trimStart: number; trimEnd: number; url: string | null }

// Dots for the scenes: filled when recorded, ringed for the one shown. Each one goes to its scene.
function SceneDots({ scenes, done, current, onGo }: { scenes: Scene[]; done: Set<number>; current: number; onGo: (i: number) => void }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label={t('sceneOf', { n: current + 1, total: scenes.length })}>
      {scenes.map((s, i) => (
        <li key={s.sceneIndex}>
          <button
            type="button"
            onClick={() => onGo(i)}
            aria-current={i === current ? 'step' : undefined}
            aria-label={`${t('sceneDot', { n: i + 1 })}, ${done.has(s.sceneIndex) ? t('sceneDone') : t('sceneToDo')}`}
            className={`grid h-7 w-7 place-items-center rounded-full text-xs font-semibold ${
              done.has(s.sceneIndex) ? 'bg-emerald-600 text-white' : 'bg-stone-200 text-stone-600'
            } ${i === current ? 'ring-2 ring-stone-900 ring-offset-2' : ''}`}
          >
            {i + 1}
          </button>
        </li>
      ))}
    </ol>
  )
}

function SceneRecorder({
  storyId,
  scenes,
  clips,
  current,
  onGo,
  replacesUpload,
  onFinish,
}: {
  storyId: Id<'stories'>
  scenes: Scene[]
  clips: Clip[]
  current: number
  onGo: (i: number) => void
  replacesUpload: boolean
  onFinish: () => void
}) {
  const generateUploadUrl = useMutation(api.recordings.generateUploadUrl)
  const saveClip = useMutation(api.recordings.saveClip)
  const removeClip = useMutation(api.recordings.removeClip)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const scene = scenes[current]
  const clip = clips.find((c) => c.sceneIndex === scene.sceneIndex)
  const done = new Set(clips.map((c) => c.sceneIndex))
  const left = scenes.length - done.size

  async function save(blob: Blob, measured: number) {
    setSaving(true)
    setProblem(null)
    try {
      const bounds = await speechBounds(blob, measured)
      if (!bounds.heard) {
        setProblem(t('couldNotHear'))
        return
      }
      const uploadUrl = await generateUploadUrl()
      const response = await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': blob.type || 'audio/webm' }, body: blob })
      if (!response.ok) throw new Error('upload failed')
      const { storageId } = (await response.json()) as { storageId: Id<'_storage'> }
      await saveClip({ storyId, sceneIndex: scene.sceneIndex, audioFileId: storageId, durationSec: bounds.duration, trimStart: bounds.start, trimEnd: bounds.end })
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  const button = 'rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:border-stone-500 disabled:opacity-40'
  return (
    <section className="mt-5">
      <p className="text-stone-600">{t('readCalmly')}</p>
      {replacesUpload && <p className="mt-1 text-sm text-amber-800">{t('recordReplacesUpload')}</p>}
      <div className="mt-4">
        <SceneDots scenes={scenes} done={done} current={current} onGo={onGo} />
      </div>
      <p className="mt-3 text-sm font-semibold text-stone-500">{t('sceneOf', { n: current + 1, total: scenes.length })}</p>

      <div className="mt-2 overflow-hidden rounded-2xl border border-stone-200 bg-white">
        {scene.picture?.url && (
          <img key={scene.picture.url} src={scene.picture.url} alt={scene.picture.alt} className="mx-auto max-h-[20dvh] w-auto object-contain mix-blend-multiply" />
        )}
        <div className="max-h-[28dvh] overflow-y-auto px-4 py-3">
          <p className="whitespace-pre-line font-serif text-lg leading-relaxed text-stone-800">{scene.text}</p>
        </div>
      </div>

      <div className="mt-3">
        {/* The record button stays in reach above the phone's tab bar while the text scrolls. */}
        <div className="sticky bottom-[5.25rem] z-10 -mx-4 bg-[#fafaf9]/95 px-4 py-2 backdrop-blur md:bottom-0">
          <Recorder key={scene.sceneIndex} hasTake={Boolean(clip)} saving={saving} onTake={save} />
        </div>
        {problem && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {problem}
          </p>
        )}
        {clip?.url && !saving && (
          <div className="mt-4 rounded-xl border border-stone-200 bg-white p-3">
            <div className="mb-1 flex flex-wrap items-center justify-between">
              <p className="text-sm font-medium text-emerald-800">✓ {t('clipSaved')} · {clock(clip.trimEnd - clip.trimStart)}</p>
              <ConfirmDelete
                key={scene.sceneIndex}
                label={t('deleteTake')}
                question={t('confirmDeleteTake')}
                onDelete={() => removeClip({ storyId, sceneIndex: scene.sceneIndex })}
                askClassName="order-last mt-2 mb-2 basis-full"
              />
            </div>
            <AudioPlayer key={clip.url} parts={[{ url: clip.url, start: clip.trimStart, end: clip.trimEnd, sceneIndex: scene.sceneIndex }]} label={t('playBack')} />
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <button type="button" onClick={() => onGo(current - 1)} disabled={current === 0} className={button}>
          ← {t('previousScene')}
        </button>
        {current < scenes.length - 1 ? (
          <button type="button" onClick={() => onGo(current + 1)} className={button}>
            {t('nextScene')} →
          </button>
        ) : (
          <button type="button" onClick={onFinish} className="rounded-full bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700">
            {t('finish')}
          </button>
        )}
      </div>
      <p className="mt-4 text-sm text-stone-500">{left === 0 ? t('allScenesDone') : left === 1 ? t('sceneLeft') : t('scenesLeft', { count: left })}</p>
      <p className="mt-1 text-sm text-stone-500">{t('draftSaved')}</p>
    </section>
  )
}

// The big record button with a timer and a live level, for one scene's take.
function Recorder({ hasTake, saving, onTake }: { hasTake: boolean; saving: boolean; onTake: (blob: Blob, durationSec: number) => void }) {
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [level, setLevel] = useState(0)
  const [problem, setProblem] = useState<VoiceKey | null>(null)
  const stopRef = useRef<() => void>(() => {})

  // Stops the microphone if the scene changes or the page closes mid-recording.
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
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)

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
      if (blob.size > 0) onTake(blob, Math.min(MAX_SEC, (Date.now() - startedAt) / 1000))
    }
    stopRef.current = stop
    recorder.start(1000)
    setElapsed(0)
    setRecording(true)
  }

  const label = recording ? t('stopRecording') : hasTake ? t('reRecord') : t('recordScene')
  return (
    <div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => (recording ? stopRef.current() : void start())}
          disabled={saving}
          aria-label={label}
          className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-4 border-stone-200 bg-white hover:border-stone-300 disabled:opacity-50"
        >
          {recording ? <span className="h-7 w-7 rounded-md bg-stone-900" /> : <span className="h-10 w-10 rounded-full bg-red-600" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-stone-800" aria-live="polite">
            {saving ? t('savingClip') : recording ? `${t('recordingNow')} · ${clock(elapsed)}` : label}
          </p>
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
    </div>
  )
}

// A trash button that asks first, in place (no browser dialog, which the installed app handles badly).
function ConfirmDelete({
  label,
  question,
  onDelete,
  askClassName = '',
}: {
  label: string
  question: string
  onDelete: () => Promise<unknown>
  askClassName?: string
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setProblem(null)
    try {
      await onDelete()
    } catch (err) {
      setProblem(errorText(err))
      setBusy(false)
    }
  }

  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-stone-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-stone-900"
      >
        <TrashIcon className="h-5 w-5" />
        {label}
      </button>
    )
  }
  return (
    <div role="alertdialog" aria-label={label} className={`rounded-lg border border-red-200 bg-red-50 p-3 text-sm ${askClassName}`}>
      <p className="text-red-900">{question}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={() => void remove()} className="min-h-11 rounded-full bg-red-700 px-4 font-semibold text-white hover:bg-red-600 disabled:opacity-50">
          {t('delete')}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className="min-h-11 rounded-full border border-stone-300 bg-white px-4 font-semibold hover:border-stone-500">
          {t('keep')}
        </button>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-red-700">
          {problem}
        </p>
      )}
    </div>
  )
}

// "Delete recording": throws away the whole draft for this story (every take, or the uploaded file).
function DeleteDraft({ recordingId, onDeleted }: { recordingId: Id<'recordings'>; onDeleted: () => void }) {
  const remove = useMutation(api.recordings.remove)
  return (
    <div className="mt-8 flex justify-end border-t border-stone-200 pt-3">
      <ConfirmDelete
        askClassName="w-full"
        label={t('deleteDraft')}
        question={t('confirmDeleteDraft')}
        onDelete={async () => {
          await remove({ id: recordingId })
          onDeleted()
        }}
      />
    </div>
  )
}

type Draft = NonNullable<ReturnType<typeof useQuery<typeof api.recordings.draftFor>>>

function Uploader({
  storyId,
  draft,
  clipCount,
  onUploaded,
  onMark,
  onSend,
}: {
  storyId: Id<'stories'>
  draft: Draft | null
  clipCount: number
  onUploaded: () => void
  onMark: () => void
  onSend: () => void
}) {
  const generateUploadUrl = useMutation(api.recordings.generateUploadUrl)
  const saveUpload = useMutation(api.recordings.saveUpload)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputId = useId()

  async function choose(file: File | undefined) {
    setProblem(null)
    if (!file) return
    const type = audioTypeOf(file)
    if (!type) return setProblem(t('fileNotAudio'))
    if (file.size > MAX_BYTES) return setProblem(t('fileTooBig'))
    const url = URL.createObjectURL(file)
    const durationSec = await measureDuration(url)
    URL.revokeObjectURL(url)
    if (durationSec === null) return setProblem(t('fileNotAudio'))
    if (durationSec > MAX_SEC) return setProblem(t('fileTooLong'))
    setBusy(true)
    try {
      const uploadUrl = await generateUploadUrl()
      const response = await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': type }, body: file })
      if (!response.ok) throw new Error('upload failed')
      const { storageId } = (await response.json()) as { storageId: Id<'_storage'> }
      await saveUpload({ storyId, audioFileId: storageId, durationSec })
      onUploaded()
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const upload = draft?.upload
  return (
    <section className="mt-5">
      {upload?.url && (
        <div className="mb-5 rounded-xl border border-stone-200 bg-white p-4">
          <p className="text-sm font-medium text-stone-700">{t('yourFile', { length: clock(upload.durationSec) })}</p>
          <div className="mt-2">
            <AudioPlayer key={upload.url} parts={[{ url: upload.url, start: 0, end: upload.durationSec, sceneIndex: null }]} label={t('playBack')} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {upload.sceneStarts ? (
              <>
                <span className="text-sm text-emerald-800">✓ {t('marksDone')}</span>
                <button type="button" onClick={onMark} className="text-sm font-medium text-stone-600 underline">
                  {t('remarkScenes')}
                </button>
                <button type="button" onClick={onSend} className="rounded-full bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700">
                  {t('next')}
                </button>
              </>
            ) : (
              <button type="button" onClick={onMark} className="rounded-full bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700">
                {t('markScenesButton')}
              </button>
            )}
          </div>
        </div>
      )}
      {clipCount > 0 && <p className="mb-3 text-sm text-amber-800">{t('uploadReplacesClips', { count: clipCount })}</p>}
      <label htmlFor={inputId} className={`inline-flex cursor-pointer rounded-full border border-stone-300 bg-white px-5 py-2.5 font-semibold hover:border-stone-500 ${busy ? 'opacity-50' : ''}`}>
        {busy ? t('sending') : t('chooseFile')}
      </label>
      <input id={inputId} type="file" disabled={busy} accept="audio/*,.mp3,.m4a,.mp4,.wav,.webm" className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
      <p className="mt-2 text-sm text-stone-500">{t('fileHint')}</p>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {problem}
        </p>
      )}
    </section>
  )
}

// "Mark the scenes": the uploaded file plays, and each tap on "Next scene" marks where the next one begins.
function SceneMarker({ recordingId, url, scenes, onDone }: { recordingId: Id<'recordings'>; url: string; scenes: Scene[]; onDone: () => void }) {
  const save = useMutation(api.recordings.saveSceneMarks)
  const audio = useRef<HTMLAudioElement>(null)
  const [starts, setStarts] = useState<number[]>([0])
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const scene = scenes[starts.length - 1]
  const finished = starts.length === scenes.length

  async function mark() {
    const at = audio.current?.currentTime ?? 0
    if (at <= starts[starts.length - 1]) return
    const next = [...starts, Math.round(at * 100) / 100]
    setStarts(next)
    if (next.length === scenes.length) {
      try {
        await save({ recordingId, sceneStarts: next })
      } catch (err) {
        setProblem(errorText(err))
      }
    }
  }

  function startOver() {
    setStarts([0])
    setProblem(null)
    if (audio.current) {
      audio.current.currentTime = 0
      void audio.current.play()
    }
  }

  return (
    <section className="mt-5">
      <h2 className="text-xl font-semibold text-stone-700">{t('markTitle')}</h2>
      <p className="mt-1 text-stone-600">{t('markIntro')}</p>
      <audio
        ref={audio}
        src={url}
        controls
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        className="mt-4 w-full"
      />
      <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-4">
        <p className="text-sm font-semibold text-stone-500">
          {t('sceneOf', { n: starts.length, total: scenes.length })} · {clock(starts[starts.length - 1])}
        </p>
        <p className="mt-2 line-clamp-6 whitespace-pre-line font-serif text-lg leading-relaxed text-stone-800">{scene.text}</p>
      </div>
      {finished ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-emerald-800">✓ {t('marksDone')}</span>
          <button type="button" onClick={onDone} className="rounded-full bg-stone-900 px-5 py-2 font-semibold text-white hover:bg-stone-700">
            {t('next')}
          </button>
          <button type="button" onClick={startOver} className="text-sm font-medium text-stone-600 underline">
            {t('markStartOver')}
          </button>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void mark()}
            disabled={!playing || time <= starts[starts.length - 1]}
            className="rounded-full bg-stone-900 px-6 py-3 text-lg font-semibold text-white hover:bg-stone-700 disabled:opacity-40"
          >
            {t('markNow')} →
          </button>
          {starts.length > 1 && (
            <button type="button" onClick={startOver} className="text-sm font-medium text-stone-600 underline">
              {t('markStartOver')}
            </button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {problem}
        </p>
      )}
    </section>
  )
}

// After "Send for review": what happens next, and where to find the recording.
function SentScreen({ storyLink }: { storyLink: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
      <p aria-hidden className="text-3xl text-emerald-700">✓</p>
      <h2 ref={heading} tabIndex={-1} className="mt-2 text-xl font-semibold text-emerald-900 outline-none">
        {t('sentTitle')}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-emerald-900">{t('sentText')}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <Link to="/recordings" className="inline-flex min-h-11 items-center rounded-full bg-stone-900 px-5 font-semibold text-white hover:bg-stone-700">
          {t('sentToMine')}
        </Link>
        <Link to={storyLink} className="inline-flex min-h-11 items-center rounded-full border border-stone-300 bg-white px-5 font-semibold hover:border-stone-500">
          {t('backToStory')}
        </Link>
      </div>
    </section>
  )
}

function SendForm({
  recordingId,
  missing,
  usingUpload,
  onBack,
  onSent,
}: {
  recordingId: Id<'recordings'> | null
  missing: number
  usingUpload: boolean
  onBack: () => void
  onSent: () => void
}) {
  const lastName = useQuery(api.recordings.lastNarratorName)
  const submit = useMutation(api.recordings.submit)
  const [name, setName] = useState<string | null>(null)
  const [language, setLanguage] = useState<Locale>(defaultLanguage)
  const [visibility, setVisibility] = useState<'public' | 'link'>('public')
  const [consent, setConsent] = useState(false)
  const [child, setChild] = useState(false)
  const [parent, setParent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = { name: useId(), language: useId(), visibility: useId() }
  const narrator = name ?? lastName ?? ''
  const ready = recordingId !== null && missing === 0

  async function send() {
    setError(null)
    if (!ready) return setError(usingUpload ? t('needMarks') : t('needRecording'))
    if (!narrator.trim()) return setError(t('needName'))
    if (!consent) return setError(t('needConsent'))
    if (child && !parent) return setError(t('needParentConsent'))
    setBusy(true)
    try {
      await submit({ recordingId: recordingId!, narratorName: narrator, language, visibility, consentGiven: consent, containsChildVoice: child, parentConsentGiven: child ? parent : undefined })
      onSent()
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <section className="mt-6 space-y-5">
      <button type="button" onClick={onBack} className="text-sm font-medium text-stone-600 underline">
        ← {t('previous')}
      </button>
      <h2 className="text-xl font-semibold text-stone-700">{t('detailsTitle')}</h2>
      <p className={`text-sm ${ready ? 'text-emerald-800' : 'text-amber-800'}`}>
        {ready ? t('allScenesDone') : usingUpload ? t('needMarks') : missing === 1 ? t('sceneLeft') : t('scenesLeft', { count: missing })}
      </p>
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
        <Check
          checked={child}
          onChange={(on) => {
            setChild(on)
            if (!on) setParent(false)
          }}
          text="childVoice"
        />
        {child && <Check checked={parent} onChange={setParent} text="parentConsent" className="ml-7" />}
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <button type="button" onClick={() => void send()} disabled={busy || !ready} className="w-full rounded-full bg-stone-900 px-6 py-3 text-lg font-semibold text-white hover:bg-stone-700 disabled:opacity-40 sm:w-auto">
        {busy ? t('sending') : t('sendForReview')}
      </button>
    </section>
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
