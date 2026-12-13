import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { ConvexError } from 'convex/values'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import { formatDate } from '../format'
import { durationText, languageName, voiceText as t, type VoiceKey } from '../i18n/voice'
import { storyPath } from '../storyLinks'
import { AudioPlayer } from './AudioPlayer'

// S5, in Review: recordings waiting for an admin, and those already approved (which can be unpublished)
// or rejected (which can still be approved).
type Status = 'pending' | 'approved' | 'rejected'
type Item = FunctionReturnType<typeof api.recordings.queue>[number]

const TABS: { status: Status; label: VoiceKey }[] = [
  { status: 'pending', label: 'tabPending' },
  { status: 'approved', label: 'tabApproved' },
  { status: 'rejected', label: 'tabRejected' },
]
const REASONS: VoiceKey[] = ['reasonNoise', 'reasonWrongStory', 'reasonContent']

export function RecordingModeration() {
  const [status, setStatus] = useState<Status>('pending')
  const items = useQuery(api.recordings.queue, { status })
  // Opened from the "to review" badge: go straight to this section.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash === '#recordings') document.getElementById('recordings')?.scrollIntoView()
  }, [hash])
  return (
    <>
      <h2 id="recordings" className="mt-10 scroll-mt-24 text-lg font-semibold">
        {t('moderation')}
      </h2>
      <p className="mt-1 text-sm text-stone-500">{t('moderationHint')}</p>
      <div role="tablist" className="mt-3 flex gap-4 border-b border-stone-200">
        {TABS.map((tab) => (
          <button
            key={tab.status}
            type="button"
            role="tab"
            aria-selected={status === tab.status}
            onClick={() => setStatus(tab.status)}
            className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${status === tab.status ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`}
          >
            {t(tab.label)}
          </button>
        ))}
      </div>
      {items === undefined ? (
        <p className="mt-3 text-stone-500">{t('loading')}</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-stone-500">{t('nothingHere')}</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {items.map((item) => (
            <RecordingCard key={item._id} item={item} />
          ))}
        </ul>
      )}
    </>
  )
}

function RecordingCard({ item }: { item: Item }) {
  const review = useMutation(api.recordings.review)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(decision: 'approved' | 'rejected') {
    setBusy(true)
    setError(null)
    try {
      await review({ id: item._id, decision, reason: decision === 'rejected' ? reason : undefined })
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : 'Something went wrong.')
      setBusy(false)
    }
  }

  const button = 'rounded-full px-4 py-1.5 text-sm font-medium disabled:opacity-50'
  return (
    <li className="rounded-xl border border-stone-200 bg-white p-5">
      {item.story ? (
        <Link to={storyPath(item.story)} className="font-serif text-xl font-semibold hover:underline">
          {item.story.title}
        </Link>
      ) : (
        <p className="text-stone-500">{t('storyGone')}</p>
      )}
      <p className="mt-1 text-sm text-stone-600">
        {item.narratorName} · {languageName(item.language)} · {durationText(item.durationSec)} ·{' '}
        {item.visibility === 'public' ? t('publicBadge') : t('linkOnlyBadge')} · {t('sentOn', { date: formatDate(item.submittedAt) })}
      </p>
      {item.containsChildVoice && <p className="mt-1 text-sm font-semibold text-amber-800">{t('childVoiceFlag')}</p>}
      {item.rejectionReason && <p className="mt-1 text-sm text-stone-600">{t('reason', { reason: item.rejectionReason })}</p>}
      {item.parts && (
        <div className="mt-3">
          <AudioPlayer parts={item.parts} label={t('playRecordingBy', { name: item.narratorName })} />
        </div>
      )}
      {rejecting ? (
        <div className="mt-4 space-y-2">
          <p className="text-sm font-medium text-stone-700">{t('rejectReason')}</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((key) => (
              <button key={key} type="button" onClick={() => setReason(t(key))} className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm hover:border-stone-500">
                {t(key)}
              </button>
            ))}
          </div>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} aria-label={t('rejectReason')} className="block w-full rounded-lg border border-stone-300 px-3 py-2" />
          <div className="flex gap-2">
            <button type="button" onClick={() => void decide('rejected')} disabled={busy || !reason.trim()} className={`${button} bg-red-700 text-white hover:bg-red-600`}>
              {item.status === 'approved' ? t('unpublish') : t('confirmReject')}
            </button>
            <button type="button" onClick={() => setRejecting(false)} disabled={busy} className={`${button} border border-stone-300 bg-white hover:bg-stone-100`}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {item.status !== 'approved' && (
            <button type="button" onClick={() => void decide('approved')} disabled={busy} className={`${button} bg-stone-900 text-white hover:bg-stone-700`}>
              {t('approve')}
            </button>
          )}
          {item.status !== 'rejected' && (
            <button type="button" onClick={() => setRejecting(true)} disabled={busy} className={`${button} border border-stone-300 bg-white hover:bg-stone-100`}>
              {item.status === 'approved' ? t('unpublish') : t('reject')}
            </button>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </li>
  )
}
