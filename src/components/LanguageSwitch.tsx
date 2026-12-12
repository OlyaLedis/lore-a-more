import { NAMES, TEXT, type StoryLanguageState } from '../storyLanguage'

// "Read in: EN · DE · RU", shown only when the story has more than one language.
export function LanguageSwitch({ state, dark = false, className = '' }: { state: StoryLanguageState; dark?: boolean; className?: string }) {
  if (state.available.length < 2) return null
  return (
    <div role="group" aria-label={TEXT[state.reading].readIn} className={`flex items-center gap-1.5 text-sm ${className}`}>
      <span className={dark ? 'text-stone-400' : 'text-stone-500'}>{TEXT[state.reading].readIn}:</span>
      {state.available.map(({ language }) => {
        const on = language === state.reading
        return (
          <button
            key={language}
            type="button"
            lang={language}
            aria-pressed={on}
            aria-label={NAMES[language]}
            onClick={() => state.setChosen(language)}
            className={`rounded-full px-2.5 py-0.5 font-semibold ${
              on ? (dark ? 'bg-stone-100 text-stone-900' : 'bg-stone-900 text-white') : dark ? 'text-stone-300 hover:bg-stone-800' : 'text-stone-600 hover:bg-stone-200'
            }`}
          >
            {language.toUpperCase()}
          </button>
        )
      })}
    </div>
  )
}

// The quiet note under the title for automatic or out-of-date translations.
export function TranslationNote({ state, dark = false, className = '' }: { state: StoryLanguageState; dark?: boolean; className?: string }) {
  if (!state.note) return null
  return <p className={`text-sm italic ${dark ? 'text-stone-400' : 'text-stone-500'} ${className}`}>{state.note}</p>
}
