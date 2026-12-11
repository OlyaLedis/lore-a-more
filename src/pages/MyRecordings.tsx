import { useMutation, useQuery } from 'convex/react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { FunctionReturnType } from 'convex/server'
import { useBackLink } from '../backLink'
import { AudioPlayer } from '../components/AudioPlayer'
import { BackLink } from '../components/BackLink'
import { durationText, languageLabel, voiceText as t } from '../i18n/voice'
import { listenUrl } from '../listen'
import { storyKey, storyPath } from '../storyLinks'

type Recording = FunctionReturnType<typeof api.recordings.mine>[number]

const BADGE: Record<Exclude<Recording['status'], 'draft'>, { text: 'statusPending' | 'statusApproved' | 'statusRejected'; className: string }> = {
  pending: { text: 'statusPending', className: 'bg-amber-100 text-amber-900' },
  approved: { text: 'statusApproved', className: 'bg-emerald-100 text-emerald-900' },
  rejected: { text: 'statusRejected', className: 'bg-red-100 text-red-900' },
}

// S4: the signed-in person's recordings with their review status.
export default function MyRecordings() {
  const recordings = useQuery(api.recordings.mine)
  const back = useBackLink({ to: '/account', label: 'Account' })
  const justSent = (useLocation().state as { sent?: boolean } | null)?.sent

  return (
    <div>
      <BackLink back={back} />
      <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight text-stone-700 sm:text-3xl">{t('myRecordings')}</h1>
      {justSent && (
        <p role="status" className="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-emerald-900">
          {t('sent')}
        </p>
      )}
      {recordings === undefined ? (
        <p className="mt-6 text-stone-500">{t('loading')}</p>
      ) : recordings.length === 0 ? (
        <p className="mt-6 text-stone-600">{t('myRecordingsEmpty')}</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {recordings.map((r) => (
            <RecordingItem key={r._id} recording={r} />
          ))}
        </ul>
      )}
    </div>
  )
}

function RecordingItem({ recording: r }: { recording: Recording }) {
  const remove = useMutation(api.recordings.remove)
  const [confirming, setConfirming] = useState(false)
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(listenUrl(r.shareSlug))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt(t('copyLink'), listenUrl(r.shareSlug))
    }
  }

  const button = 'rounded-full border border-stone-300 bg-white px-4 py-1.5 text-sm font-semibold hover:border-stone-500 disabled:opacity-50'
  return (
    <li className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        {r.status === 'draft' ? (
          <span className="rounded-full bg-stone-200 px-2.5 py-0.5 text-sm font-semibold text-stone-800">
            {t('draftBadge', { done: r.scenesDone, total: r.scenesTotal })}
          </span>
        ) : (
          <>
            <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${BADGE[r.status].className}`}>{t(BADGE[r.status].text)}</span>
            <span className="text-sm text-stone-500">
              {r.visibility === 'public' ? t('publicBadge') : t('linkOnlyBadge')} · {languageLabel(r.language)} · {durationText(r.durationSec)}
            </span>
          </>
        )}
      </div>
      {r.story ? (
        <Link to={storyPath(r.story)} className="mt-2 block font-serif text-xl font-semibold text-stone-900 hover:underline">
          {r.story.title}
        </Link>
      ) : (
        <p className="mt-2 text-stone-500">{t('storyGone')}</p>
      )}
      {r.narratorName && <p className="text-sm text-stone-500">{t('readBy', { name: r.narratorName })}</p>}
      {r.status === 'rejected' && r.rejectionReason && <p className="mt-2 text-stone-700">{t('reason', { reason: r.rejectionReason })}</p>}
      {r.parts && (
        <div className="mt-3">
          <AudioPlayer parts={r.parts} label={t('playRecordingBy', { name: r.narratorName })} />
        </div>
      )}
      {confirming ? (
        <div role="alertdialog" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
          <p className="text-red-900">{t('confirmDelete')}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" autoFocus onClick={() => void remove({ id: r._id })} className="rounded-full bg-red-700 px-4 py-1.5 font-semibold text-white hover:bg-red-600">
              {t('delete')}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={button}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {r.status === 'draft' && r.story && (
            <Link to={`/story/${storyKey(r.story)}/record`} className="rounded-full bg-stone-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-stone-700">
              {t('continueRecording')}
            </Link>
          )}
          {r.status === 'approved' && (
            <>
              <button type="button" onClick={() => void copy()} className={button} aria-live="polite">
                {copied ? t('copied') : t('copyLink')}
              </button>
              <Link to={`/recordings/${r._id}/postcard`} className={button}>
                {t('makePostcard')}
              </Link>
            </>
          )}
          <button type="button" onClick={() => setConfirming(true)} className={button}>
            {t('delete')}
          </button>
        </div>
      )}
    </li>
  )
}
