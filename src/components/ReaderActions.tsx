import { useConvexAuth, useMutation, useQuery } from 'convex/react'
import { ConvexError } from 'convex/values'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import { BASKET_NAME, TO_TELL_NAME, addToTell, isToTell, isTold, removeToTell, type BasketStory } from '../basket'
import { updateBasket, useBasket } from '../useBasket'
import { Apple } from './Apple'
import { BookmarkIcon, CheckIcon, PinIcon } from './Icons'

const button =
  'inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition disabled:opacity-50'

// "To tell" (kept on this phone, no sign-in needed: src/basket.ts) and, for signed-in readers, Mark as visited.
export function ReaderActions({ story, hasPlace }: { story: BasketStory; hasPlace: boolean }) {
  const { isAuthenticated } = useConvexAuth()
  const storyId = story.id as Id<'stories'>
  const state = useQuery(api.library.storyState, isAuthenticated ? { storyId } : 'skip')
  const setVisited = useMutation(api.library.setVisited)
  const basket = useBasket()
  const location = useLocation()
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : 'Something went wrong.')
    }
  }

  const told = isTold(basket, story.id)
  const toTell = isToTell(basket, story.id)
  const visited = state?.visited ?? null
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {told ? (
          <Link
            to="/library"
            className={`${button} border-stone-300 bg-white hover:border-stone-500`}
          >
            <Apple full size={18} />
            In {BASKET_NAME.toLowerCase()}
          </Link>
        ) : (
          <button
            type="button"
            aria-pressed={toTell}
            onClick={() => updateBasket((b) => (toTell ? removeToTell(b, story.id) : addToTell(b, story)))}
            className={`${button} ${toTell ? 'border-orange-600 bg-orange-50 text-orange-800' : 'border-stone-300 bg-white hover:border-stone-500'}`}
          >
            <BookmarkIcon filled={toTell} className="h-4 w-4" />
            {TO_TELL_NAME}
          </button>
        )}
        {hasPlace && isAuthenticated && (
          <button
            type="button"
            aria-pressed={visited !== null}
            disabled={!state}
            onClick={() => run(() => setVisited({ storyId, visited: visited === null }))}
            className={`${button} ${visited ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-stone-300 bg-white hover:border-stone-500'}`}
          >
            {visited ? <CheckIcon className="h-4 w-4" /> : <PinIcon className="h-4 w-4" />}
            {visited ? 'Visited' : 'Mark as visited'}
          </button>
        )}
      </div>
      {!isAuthenticated && hasPlace && (
        <p className="mt-2 text-sm text-stone-500">
          <Link to="/signin" state={{ from: location.pathname }} className="font-medium text-stone-900 underline">
            Sign in
          </Link>{' '}
          to keep track of places you've been.
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  )
}

// Admins add a published story to Seasonal Stories, or take it out.
export function SeasonalToggle({ storyId }: { storyId: Id<'stories'> }) {
  const featured = useQuery(api.discover.isSeasonal, { storyId })
  const setSeasonal = useMutation(api.discover.setSeasonal)
  if (featured === undefined || featured === null) return null
  return (
    <button
      type="button"
      aria-pressed={featured}
      onClick={() => void setSeasonal({ storyId, featured: !featured })}
      className={`${button} ${featured ? 'border-indigo-700 bg-indigo-50 text-indigo-800' : 'border-dashed border-stone-400 text-stone-600 hover:border-stone-600'}`}
    >
      {featured ? 'In Seasonal Stories (remove)' : 'Add to Seasonal Stories'}
    </button>
  )
}
