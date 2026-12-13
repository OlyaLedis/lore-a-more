import { useConvexAuth, useQuery } from 'convex/react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../convex/_generated/api'
import type { Id } from '../../convex/_generated/dataModel'
import type { StoredCategory } from '../../convex/taxonomy'
import {
  BASKET_NAME,
  TO_TELL_NAME,
  applesOf,
  lastTold,
  removeToTell,
  type BasketStory,
} from '../basket'
import { useBackLink } from '../backLink'
import { Apple } from '../components/Apple'
import { BackLink } from '../components/BackLink'
import { PinIcon } from '../components/Icons'
import { PageHeader } from '../components/PageHeader'
import { StoryCard, StoryCover, type CardStory } from '../components/StoryCard'
import { storyPath } from '../storyLinks'
import { updateBasket, useBasket } from '../useBasket'

// The Library: "Our basket" (stories the family has told, kept only on this phone) and "To tell" (saved for
// later), for everyone, signed in or not; then, for signed-in readers, Recently Played and Places You've Been.
export default function Library() {
  const { isAuthenticated, isLoading } = useConvexAuth()
  const basket = useBasket()
  // A tab, but often opened from a story ("In our basket"): like Search, a back link when there's a page
  // before it in this tab.
  const back = useBackLink(null)
  const recentlyPlayed = useQuery(api.library.recentlyPlayed, isAuthenticated ? {} : 'skip')
  const placesVisited = useQuery(api.library.placesVisited, isAuthenticated ? {} : 'skip')
  // Current tiles for the stories on this phone; without a connection the cards use the type's colour.
  const ids = [...basket.told, ...basket.toTell].map((s) => s.id)
  const cards = useQuery(api.library.cards, ids.length ? { ids } : 'skip')
  const cardFor = (story: BasketStory): CardStory => {
    const live = cards?.find((c) => c._id === story.id)
    return (
      live ?? {
        _id: story.id as Id<'stories'>,
        code: story.code,
        title: story.title,
        category: story.category as StoredCategory | undefined,
        place: story.place?.split(',')[0],
      }
    )
  }

  return (
    <div>
      <BackLink back={back} className="mb-2" />
      <PageHeader
        title="Library"
        hideTitle
        subtitle={
          <>
            {BASKET_NAME} stays on this phone; nobody else can see it.
            {isAuthenticated && (
              <>
                {' '}
                <Link to="/mine" className="font-medium text-orange-700 hover:underline">
                  Stories you've written
                </Link>
              </>
            )}
          </>
        }
      />

      <section aria-labelledby="basket-heading">
        <h2 id="basket-heading" className="text-xl font-semibold tracking-tight text-stone-700 sm:text-2xl">
          {BASKET_NAME}
        </h2>
        {basket.told.length === 0 ? (
          <p className="mt-3 rounded-2xl bg-stone-100 px-5 py-4 text-stone-600">
            When you finish telling a story with the three apples at its end, it goes here.
          </p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">
            {basket.told.map((entry) => {
              const card = cardFor(entry)
              const apples = applesOf(entry)
              const day = lastTold(entry)
              return (
                <li key={entry.id}>
                  <Link to={storyPath(card)} className="group block rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-stone-900">
                    <StoryCover category={card.category} cover={card.cover} className="transition group-hover:brightness-105" />
                    <p className="mt-3 line-clamp-2 font-serif text-[17px] font-semibold leading-[1.3] text-stone-900 group-hover:underline sm:text-lg">
                      {card.title}
                    </p>
                    {card.place && (
                      <p className="mt-1 flex items-center gap-1 truncate text-sm text-stone-500">
                        <PinIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{card.place}</span>
                      </p>
                    )}
                    <p className="mt-1 text-sm text-stone-600">Told {formatDay(day)}</p>
                    <p className="mt-1.5 flex gap-0.5" role="img" aria-label={apples === 3 ? 'Three apples fell' : 'Two apples fell'}>
                      {Array.from({ length: apples }, (_, i) => (
                        <Apple key={i} full size={22} />
                      ))}
                    </p>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="totell-heading" className="mt-10">
        <h2 id="totell-heading" className="text-lg font-semibold tracking-tight text-stone-700">
          {TO_TELL_NAME}
        </h2>
        {basket.toTell.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">
            Tap <strong>{TO_TELL_NAME}</strong> on a story to keep it here until you tell it.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
            {basket.toTell.map((entry) => {
              const card = cardFor(entry)
              return (
                <li key={entry.id} className="flex items-center gap-3 px-3 py-2">
                  <Link to={storyPath(card)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 hover:underline">
                    <span className="w-12 shrink-0">
                      <StoryCover category={card.category} cover={card.cover} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-serif font-semibold text-stone-900">{card.title}</span>
                      {card.place && <span className="block truncate text-sm text-stone-500">{card.place}</span>}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => updateBasket((b) => removeToTell(b, entry.id))}
                    aria-label={`Take ${card.title} off ${TO_TELL_NAME}`}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-xl text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {isLoading ? null : isAuthenticated ? (
        <>
          <Section
            title="Recently Played"
            stories={recentlyPlayed}
            empty="Stories you open will appear here, most recent first."
          />
          <Section
            title="Places You’ve Been"
            stories={placesVisited}
            empty={
              <>
                Use <strong>Mark as visited</strong> on a story when you've been to its place. Stories you open
                while you're there (with location on) are added too.
              </>
            }
          />
        </>
      ) : (
        <p className="mt-10 text-sm text-stone-500">
          <Link to="/signin" state={{ from: '/library' }} className="font-medium text-stone-900 underline">
            Sign in
          </Link>{' '}
          to pick up where you left off and keep track of places you've been.
        </p>
      )}
    </div>
  )
}

// "2026-12-12" as "12 Dec 2026", in the phone's own way of writing dates.
function formatDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  if (!y || !m || !d) return day
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function Section({ title, stories, empty }: { title: string; stories: CardStory[] | undefined; empty: ReactNode }) {
  return (
    <section className="mt-10" aria-label={title}>
      <h2 className="text-xl font-semibold tracking-tight text-stone-700 sm:text-2xl">{title}</h2>
      {stories === undefined ? (
        <p className="mt-3 text-stone-500">Loading…</p>
      ) : stories.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-stone-100 px-5 py-4 text-stone-600">{empty}</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4">
          {stories.map((story) => (
            <StoryCard key={story._id} story={story} wide />
          ))}
        </div>
      )}
    </section>
  )
}
