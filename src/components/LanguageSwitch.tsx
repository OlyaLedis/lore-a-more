import { NAMES, SWITCH_ORDER, TEXT, type StoryLanguageState } from '../storyLanguage'

// The story's language: RU / DE / EN, on every published story. It changes only the story's words.
export function LanguageSwitch({ state, dark = false, className = '' }: { state: StoryLanguageState; dark?: boolean; className?: string }) {
  if (!state.show) return null
  return (
    <div role="group" aria-label={TEXT.readIn} className={`flex items-center gap-1 text-sm ${className}`}>
      {SWITCH_ORDER.map((language) => {
        const on = language === state.chosen
        return (
          <button
            key={language}
            type="button"
            lang={language}
            aria-pressed={on}
            aria-label={NAMES[language]}
            onClick={() => state.setChosen(language)}
            className={`grid min-h-9 min-w-11 place-items-center rounded-full px-2.5 font-semibold ${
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

// Under the switch: "Not translated yet" when the chosen language has no version (the original shows), or,
// under a translation, one line in its own language naming the original's ("Automatisch aus dem
// Russischen übersetzt.").
export function TranslationNote({ state, dark = false, className = '' }: { state: StoryLanguageState; dark?: boolean; className?: string }) {
  if (!state.show) return null
  const quiet = dark ? 'text-stone-400' : 'text-stone-500'
  if (state.note) {
    return (
      <p role="status" className={`text-sm italic ${quiet} ${className}`}>
        {state.note}
      </p>
    )
  }
  if (!state.translatedFrom) return null
  return (
    <p lang={state.reading} className={`text-sm italic ${quiet} ${className}`}>
      {state.translatedFrom}
    </p>
  )
}

// The original's title, under a translated title (TRANSLATION.md, rule 7).
export function OriginalTitle({ state, dark = false, className = '' }: { state: StoryLanguageState; dark?: boolean; className?: string }) {
  if (!state.show || !state.originalTitle || state.originalTitle === state.title) return null
  return (
    <p lang={state.original} className={`font-serif italic ${dark ? 'text-stone-400' : 'text-stone-500'} ${className}`}>
      {state.originalTitle}
    </p>
  )
}
