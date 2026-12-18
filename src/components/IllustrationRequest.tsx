import { useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'

// Asking for a story to be illustrated (convex/illustrationRequests.ts). An author asks from their own
// published story (`AskForStory`, choosing an artist or anyone) or from an artist's profile
// (`AskIllustrator`, choosing one of their stories). Requests go to Loramore first, who passes them on.

const MAX_MESSAGE = 1000
const button = 'rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
const quietButton = 'rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:border-stone-500'
const field = 'mt-1 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base'

function errorText(err: unknown) {
  return err instanceof ConvexError ? String(err.data) : 'Something went wrong. Please try again.'
}

function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-stone-700">
        A note for the illustrator <span className="font-normal text-stone-500">(optional)</span>
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_MESSAGE}
        rows={3}
        placeholder="What you'd love to see, a scene you have in mind…"
        className={field}
      />
    </div>
  )
}

const STATUS: Record<'waiting' | 'sent' | 'declined' | 'withdrawn', (who: string) => string> = {
  waiting: (who) => `You asked ${who} to illustrate this story. Lore-a-More will pass your request on.`,
  sent: (who) => `Your request has been passed on to ${who}.`,
  declined: () => 'Your last request wasn’t passed on. You can ask again.',
  withdrawn: () => 'You withdrew your last request. You can ask again.',
}

// In the author's box on their published story.
export function AskForStory({ storyId }: { storyId: Id<'stories'> }) {
  const state = useQuery(api.illustrationRequests.forStory, { storyId })
  const artists = useQuery(api.illustrators.directory)
  const create = useMutation(api.illustrationRequests.create)
  const withdraw = useMutation(api.illustrationRequests.withdraw)
  const [open, setOpen] = useState(false)
  const [artist, setArtist] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selectId = useId()

  if (!state) return null
  const latest = state.latest
  const who = latest?.illustrator?.name ?? 'an illustrator'

  async function send() {
    setBusy(true)
    setError(null)
    try {
      await create({ storyId, illustratorId: (artist || undefined) as Id<'illustrators'> | undefined, message: note })
      setOpen(false)
      setNote('')
      setArtist('')
    } catch (err) {
      setError(errorText(err))
    }
    setBusy(false)
  }

  async function takeBack() {
    if (!latest) return
    setBusy(true)
    setError(null)
    try {
      await withdraw({ requestId: latest._id })
    } catch (err) {
      setError(errorText(err))
    }
    setBusy(false)
  }

  return (
    <div className="border-t border-stone-200 pt-3">
      {latest && <p className="text-sm text-stone-600">{STATUS[latest.status](who)}</p>}
      {latest?.status === 'waiting' && (
        <button type="button" onClick={takeBack} disabled={busy} className="mt-1 text-sm font-medium text-stone-600 underline hover:text-stone-900">
          Withdraw request
        </button>
      )}
      {state.canAsk && !open && (
        <button type="button" onClick={() => setOpen(true)} className={`${latest ? 'mt-2' : ''} ${quietButton}`}>
          Ask an illustrator
        </button>
      )}
      {state.canAsk && open && (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">
            Ask for pictures for this story. Lore-a-More reads every request first and passes it on to the artist.
          </p>
          <div>
            <label htmlFor={selectId} className="text-sm font-medium text-stone-700">
              Illustrator
            </label>
            <select id={selectId} value={artist} onChange={(e) => setArtist(e.target.value)} className={field}>
              <option value="">Any illustrator</option>
              {(artists ?? []).map((a) => (
                <option key={a._id} value={a._id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Link to="/illustrators" className="mt-1 inline-block text-sm text-stone-500 underline hover:text-stone-800">
              See the illustrators’ work
            </Link>
          </div>
          <NoteField value={note} onChange={setNote} />
          <div className="flex gap-2">
            <button type="button" onClick={send} disabled={busy} className={button}>
              {busy ? 'Sending…' : 'Send request'}
            </button>
            <button type="button" onClick={() => setOpen(false)} disabled={busy} className={quietButton}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

// On an artist's profile, for signed-in authors with a published story that has no open request.
export function AskIllustrator({ illustrator }: { illustrator: { _id: Id<'illustrators'>; name: string } }) {
  const stories = useQuery(api.illustrationRequests.askableStories)
  const create = useMutation(api.illustrationRequests.create)
  const [open, setOpen] = useState(false)
  const [story, setStory] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const selectId = useId()

  if (sent) {
    return (
      <p role="status" className="mt-4 text-sm text-stone-600">
        Request sent for “{sent}”. Lore-a-More will pass it on to {illustrator.name}.
      </p>
    )
  }
  if (!stories || stories.length === 0) return null
  const chosen = story || stories[0]._id

  async function send() {
    setBusy(true)
    setError(null)
    try {
      await create({ storyId: chosen as Id<'stories'>, illustratorId: illustrator._id, message: note })
      setSent(stories!.find((s) => s._id === chosen)?.title ?? 'your story')
    } catch (err) {
      setError(errorText(err))
    }
    setBusy(false)
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`mt-4 ${quietButton}`}>
        Ask {illustrator.name} to illustrate your story
      </button>
    )
  }
  return (
    <div className="mt-4 max-w-lg space-y-3 rounded-lg border border-stone-200 bg-white p-4">
      <p className="text-sm text-stone-600">Lore-a-More reads every request first and passes it on to {illustrator.name}.</p>
      <div>
        <label htmlFor={selectId} className="text-sm font-medium text-stone-700">
          Your story
        </label>
        <select id={selectId} value={chosen} onChange={(e) => setStory(e.target.value)} className={field}>
          {stories.map((s) => (
            <option key={s._id} value={s._id}>
              {s.title}
            </option>
          ))}
        </select>
      </div>
      <NoteField value={note} onChange={setNote} />
      <div className="flex gap-2">
        <button type="button" onClick={send} disabled={busy} className={button}>
          {busy ? 'Sending…' : 'Send request'}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={quietButton}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
