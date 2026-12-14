import { useMutation } from 'convex/react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../convex/_generated/api'
import { BASKET_NAME, ritualFor, setRitual, tell, type BasketStory } from '../basket'
import { answerThird, isTold, tapApple, thirdFell, thirdUnlocked, today, type Answer, type RitualState } from '../ritual'
import { updateBasket, useBasket } from '../useBasket'
import { Apple } from './Apple'

// The closing ritual after the last paragraph of every story (story page and reading mode), from Armenian
// tales: "Three apples fell from heaven: one for the teller, one for the listener and one for the one who
// heeds the teller." The rules are in src/ritual.ts; a told story goes into the basket on this phone
// (src/basket.ts), and one anonymous record goes to the server when the teller answers (convex/rituals.ts).
// The apples are never points: no totals, scores, or rewards.

const TEXT = {
  heading: 'And three apples fell from heaven…',
  hint: 'Say it together, then tap your apples.',
  teller: 'For the teller',
  listener: 'For the listener',
  third: 'For the one who takes the story to heart everywhere',
  thirdLocked: 'falls after the first two',
  question: 'Did your listener ask a question or talk about the story?',
  yes: 'Yes, we talked',
  no: 'Not this time',
  fellYes: 'The third apple fell for the one who takes the story to heart everywhere.',
  fellNo: 'The third apple waits for next time.',
  inBasket: `This story is in ${BASKET_NAME.toLowerCase()}.`,
  lookAround: (place: string) => `When you're at ${place}, look around: what from the story can you still see?`,
}

export type RitualStory = BasketStory & { lookFor?: string }

export function ClosingRitual({ story, dark = false, className = '' }: { story: RitualStory; dark?: boolean; className?: string }) {
  const basket = useBasket()
  const [day] = useState(() => today())
  const state = ritualFor(basket, story.id, day)
  const [asking, setAsking] = useState(false)
  const record = useMutation(api.rituals.record)
  const sending = useRef(false)
  const questionRef = useRef<HTMLDivElement>(null)

  const save = (next: RitualState, thirdApple = false) =>
    updateBasket((b) => {
      let updated = setRitual(b, story.id, day, next)
      if (isTold(next)) updated = tell(updated, story, day, thirdApple)
      return updated
    })

  const tap = (apple: 'teller' | 'listener') => save(tapApple(state, apple))

  const answer = (choice: Answer) => {
    const next = answerThird(state, choice)
    setAsking(false)
    save(next, thirdFell(next))
  }

  // One anonymous record per answered ritual: { storyId, thirdApple, day }. Tried again on the next visit
  // if the phone was offline.
  useEffect(() => {
    if (!state.answer || state.sent || sending.current) return
    sending.current = true
    record({ storyId: story.id, thirdApple: state.answer === 'yes' })
      .then(() => updateBasket((b) => setRitual(b, story.id, day, { ...ritualFor(b, story.id, day), sent: true })))
      .catch(() => {})
      .finally(() => {
        sending.current = false
      })
  }, [state.answer, state.sent, story.id, day, record])

  useEffect(() => {
    if (asking) questionRef.current?.focus()
  }, [asking])

  const unlocked = thirdUnlocked(state)
  const ink = dark ? 'text-stone-100' : 'text-stone-900'
  const quiet = dark ? 'text-stone-300' : 'text-stone-600'
  const place = story.place?.split(',')[0]?.trim()

  return (
    <section aria-labelledby={`ritual-${story.id}`} className={`text-center ${className}`}>
      <div aria-hidden className={`mb-8 text-2xl ${dark ? 'text-stone-500' : 'text-stone-400'}`}>
        ✦
      </div>
      <h2 id={`ritual-${story.id}`} className={`font-serif text-2xl font-semibold italic sm:text-3xl ${ink}`}>
        {TEXT.heading}
      </h2>
      <p className={`mt-2 ${quiet}`}>{TEXT.hint}</p>

      <div className="mx-auto mt-6 grid max-w-md grid-cols-3 gap-2">
        <AppleButton full={state.teller} label={TEXT.teller} onTap={() => tap('teller')} dark={dark} />
        <AppleButton full={state.listener} label={TEXT.listener} onTap={() => tap('listener')} dark={dark} />
        <AppleButton
          full={thirdFell(state)}
          label={TEXT.third}
          note={unlocked ? undefined : TEXT.thirdLocked}
          locked={!unlocked}
          answered={state.answer !== null}
          expanded={asking}
          onTap={() => setAsking((open) => !open)}
          dark={dark}
        />
      </div>

      {asking && !state.answer && (
        <div
          ref={questionRef}
          tabIndex={-1}
          role="group"
          aria-labelledby={`question-${story.id}`}
          className={`mx-auto mt-6 max-w-md rounded-2xl p-5 outline-none ${dark ? 'bg-stone-800' : 'bg-stone-100'}`}
        >
          <p id={`question-${story.id}`} className={`font-medium ${ink}`}>
            {TEXT.question}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => answer('yes')}
              className={`min-h-12 rounded-full px-5 py-3 font-semibold ${
                dark ? 'bg-stone-100 text-stone-900 hover:bg-white' : 'bg-stone-900 text-white hover:bg-stone-700'
              }`}
            >
              {TEXT.yes}
            </button>
            <button
              type="button"
              onClick={() => answer('no')}
              className={`min-h-12 rounded-full border px-5 py-3 font-semibold ${
                dark ? 'border-stone-500 text-stone-100 hover:border-stone-300' : 'border-stone-400 bg-white text-stone-900 hover:border-stone-700'
              }`}
            >
              {TEXT.no}
            </button>
          </div>
        </div>
      )}

      <div aria-live="polite" className={`mx-auto mt-5 max-w-md ${quiet}`}>
        {state.answer && <p className={`font-serif text-lg italic ${ink}`}>{state.answer === 'yes' ? TEXT.fellYes : TEXT.fellNo}</p>}
        {isTold(state) && <p className="mt-1 text-sm">{TEXT.inBasket}</p>}
      </div>

      {(story.lookFor || place) && (
        <p className={`mx-auto mt-8 max-w-md font-serif text-lg leading-snug ${ink}`}>
          {story.lookFor ?? (place && TEXT.lookAround(place))}
        </p>
      )}
    </section>
  )
}

function AppleButton({
  full,
  label,
  note,
  locked = false,
  answered = false,
  expanded,
  onTap,
  dark,
}: {
  full: boolean
  label: string
  note?: string
  locked?: boolean
  answered?: boolean
  expanded?: boolean
  onTap: () => void
  dark: boolean
}) {
  // An apple that has fallen (or the third, once answered) stays as it is.
  const done = full || answered
  const state = locked ? `, ${note}` : full ? ', fallen' : answered ? ', waiting for next time' : ''
  return (
    <button
      type="button"
      aria-label={`${label}${state}`}
      aria-pressed={expanded === undefined ? full : undefined}
      aria-expanded={expanded === undefined || done || locked ? undefined : expanded}
      aria-disabled={locked || done}
      onClick={() => {
        if (!locked && !done) onTap()
      }}
      className={`flex min-h-28 flex-col items-center rounded-2xl px-1 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
        dark ? 'focus-visible:outline-stone-100' : 'focus-visible:outline-stone-900'
      } ${locked ? 'cursor-not-allowed' : done ? 'cursor-default' : 'cursor-pointer'}`}
    >
      <Apple full={full} size={72} className={locked ? 'opacity-40' : ''} />
      <span className={`mt-2 text-sm font-medium leading-tight ${dark ? 'text-stone-200' : 'text-stone-800'}`}>{label}</span>
      {note && <span className={`mt-0.5 text-xs ${dark ? 'text-stone-400' : 'text-stone-500'}`}>{note}</span>}
    </button>
  )
}
