import { useQuery } from 'convex/react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { durationText, languageLabel, voiceText as t } from '../i18n/voice'
import { storyKey } from '../storyLinks'
import { AudioPlayer } from './AudioPlayer'

// People reading a story aloud (convex/recordings.ts) on its story page: the Listen block near the top
// (S1) and the invitation to record after the last scene (S1b).

type Story = { _id: Id<'stories'>; code?: string; title: string }

// A round initial for a narrator, in one of a few calm colours picked from the name.
const AVATAR_COLORS = ['bg-orange-200 text-orange-900', 'bg-sky-200 text-sky-900', 'bg-emerald-200 text-emerald-900', 'bg-violet-200 text-violet-900', 'bg-amber-200 text-amber-900']
export function VoiceAvatar({ name, className = '' }: { name: string; className?: string }) {
  const sum = [...name].reduce((n, c) => n + c.charCodeAt(0), 0)
  return (
    <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold ring-2 ring-white ${AVATAR_COLORS[sum % AVATAR_COLORS.length]} ${className}`}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

// S1: approved public recordings. Hidden when there are none.
export function ListenBlock({ story }: { story: Story }) {
  const voices = useQuery(api.recordings.forStory, { storyId: story._id })
  const [chosen, setChosen] = useState(0)
  const [open, setOpen] = useState(false)
  if (!voices || voices.length === 0) return null
  const voice = voices[Math.min(chosen, voices.length - 1)]
  const more = voices.length - 1

  return (
    <section aria-label={t('allVoices')} className="mt-5 rounded-2xl border border-stone-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex -space-x-2">
          {voices.slice(0, 4).map((v, i) => (
            <button
              key={v._id}
              type="button"
              onClick={() => {
                setChosen(i)
                setOpen(true)
              }}
              aria-label={t('playRecordingBy', { name: v.narratorName })}
              className="rounded-full"
            >
              <VoiceAvatar name={v.narratorName} />
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setOpen(true)} className="text-left text-sm text-stone-700 hover:underline">
          {t('readBy', { name: voice.narratorName })} · {durationText(voice.durationSec)} · {languageLabel(voice.language)}
        </button>
        {more > 0 && (
          <Link to={`/story/${storyKey(story)}/voices`} className="text-sm font-medium text-stone-600 underline-offset-2 hover:underline">
            {more === 1 ? t('moreVoice') : t('moreVoices', { count: more })}
          </Link>
        )}
        {/* Public recordings: anyone signed in can put them on a postcard (signing in comes first). Shown
            straight away, not only once the player is open. */}
        <Link
          to={`/recordings/${voice._id}/postcard`}
          className="ml-auto inline-flex min-h-9 items-center rounded-full border border-stone-300 px-3 text-sm font-medium text-stone-700 hover:border-stone-500"
        >
          {t('makePostcard')}
        </Link>
      </div>
      {open && (
        <div className="mt-3">
          <AudioPlayer key={voice._id} parts={voice.parts} label={t('playRecordingBy', { name: voice.narratorName })} />
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {voice.parts.some((p) => p.sceneIndex !== null) && (
              <Link to={`/listen/${voice.shareSlug}`} className="inline-block py-1 text-sm font-medium text-stone-600 underline underline-offset-2 hover:text-stone-900">
                {t('listenAlong')}
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

// S1b: after the last scene. Signing in comes first when needed (the route asks, then returns here).
export function RecordInvite({ story }: { story: Story }) {
  return (
    <section className="mt-10 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-semibold text-stone-700">{t('inviteTitle')}</h2>
      <p className="mt-1 text-stone-600">{t('inviteText')}</p>
      <Link
        to={`/story/${storyKey(story)}/record`}
        className="mt-4 inline-flex items-center gap-2 rounded-full bg-stone-900 px-5 py-2.5 font-semibold text-white hover:bg-stone-700"
      >
        <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-red-500" />
        {t('record')}
      </Link>
    </section>
  )
}

// Near the top of the story page, for the signed-in person only: their own recordings of this story that
// wait for review, so they know what they sent was saved. Nobody else sees them.
export function MyPendingRecordings({ story }: { story: Story }) {
  const mine = useQuery(api.recordings.myPendingForStory, { storyId: story._id })
  if (!mine?.length) return null
  return (
    <div className="mt-4 space-y-2">
      {mine.map((r) => (
        <Link
          key={r._id}
          to="/recordings"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-amber-50 px-4 py-3 text-stone-800 hover:bg-amber-100"
        >
          <span className="font-medium">{t('yourPending', { name: r.narratorName })}</span>
          <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-sm font-semibold text-amber-900">{t('statusPending')}</span>
          <span className="w-full text-sm text-stone-600">{t('onlyYouSee')}</span>
        </Link>
      ))}
    </div>
  )
}
