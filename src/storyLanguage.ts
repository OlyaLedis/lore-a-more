import { useQuery } from 'convex/react'
import { useState } from 'react'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'

// Reading a story in Russian, German or English. The switch (RU / DE / EN, `LanguageSwitch`) on the
// story page and in reading mode changes only the story's own words (title and scenes), never the app
// around it, which is English. The choice is remembered on this phone for every story; the first time it
// follows the phone's language (ru → RU, de → DE, anything else → EN).
//
// A story's versions come from hand-checked files (stories/<code>/, convex/translations.ts); the story's
// own text counts as the version in its `originalLanguage`. When the chosen language has no version yet,
// the original shows with a small "Not translated yet". A translation shows the original's title under its
// own and one line in the reader's language, "Translated automatically from Russian." (TRANSLATION.md:
// Status, rule 7).

export type StoryLanguage = 'en' | 'de' | 'ru'
export const SWITCH_ORDER: StoryLanguage[] = ['ru', 'de', 'en']
export const NAMES = { en: 'English', de: 'Deutsch', ru: 'Русский' } as const
export const TEXT = { readIn: 'Story language', notTranslated: 'Not translated yet' }

// The line under a translation, in the language it's read in, naming the original's language.
export const TRANSLATED_FROM: Record<StoryLanguage, Record<StoryLanguage, string>> = {
  en: { en: '', de: 'Translated automatically from German.', ru: 'Translated automatically from Russian.' },
  de: { en: 'Automatisch aus dem Englischen übersetzt.', de: '', ru: 'Automatisch aus dem Russischen übersetzt.' },
  ru: { en: 'Автоматически переведено с английского.', de: 'Автоматически переведено с немецкого.', ru: '' },
}
const KEY = 'storyplace.storyLanguage'

export const storyLanguageOf = (lang: string | undefined): StoryLanguage => (lang === 'ru' || lang === 'de' ? lang : 'en')

// The language for someone who hasn't chosen: the phone's.
export function phoneLanguage(languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): StoryLanguage {
  return storyLanguageOf(languages[0]?.slice(0, 2).toLowerCase())
}

function remembered(): StoryLanguage | null {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'en' || value === 'de' || value === 'ru' ? value : null
  } catch {
    return null
  }
}

type Version = { language: StoryLanguage; isOriginal: boolean; title: string; scenes: { sceneId: string; text: string }[] }

// Which version to show for the chosen language: that language if the story has it, else the original.
// `own` is the story's own text, in `ownLanguage`; a file in that language replaces it.
export function pickVersion(chosen: StoryLanguage, ownLanguage: StoryLanguage, versions: Version[]) {
  const languages = new Set<StoryLanguage>([ownLanguage, ...versions.map((v) => v.language)])
  const original = versions.find((v) => v.isOriginal)?.language ?? ownLanguage
  const reading = languages.has(chosen) ? chosen : original
  return {
    reading,
    original,
    version: versions.find((v) => v.language === reading) ?? null,
    translated: reading === chosen,
  }
}

export function useStoryLanguage<S extends { id: string; text: string }>(
  story: { _id: Id<'stories'>; title: string; scenes: S[]; status?: string; originalLanguage?: StoryLanguage } | null | undefined,
) {
  const published = story?.status === 'approved'
  const versions = useQuery(api.translations.forReader, story && published ? { storyId: story._id } : 'skip')
  const [chosen, setChosenState] = useState<StoryLanguage>(() => remembered() ?? phoneLanguage())
  const ownLanguage = story?.originalLanguage ?? 'en'
  const { reading, original, version, translated } = pickVersion(chosen, ownLanguage, versions ?? [])
  const isTranslation = versions !== undefined && reading !== original
  const originalTitle = (versions?.find((v) => v.language === original)?.title ?? story?.title) || ''

  const setChosen = (lang: StoryLanguage) => {
    setChosenState(lang)
    try {
      localStorage.setItem(KEY, lang)
    } catch {
      // Not remembered after this page.
    }
  }

  // A scene the version doesn't have (the story changed since the files were loaded) keeps its own text.
  const texts = new Map((version?.scenes ?? []).map((s) => [s.sceneId, s.text]))
  return {
    // Only published stories have versions; a draft shows as written, with no switch.
    show: published,
    chosen,
    reading,
    setChosen,
    title: version?.title || story?.title || '',
    scenes: (story?.scenes ?? []).map((s) => (texts.has(s.id) ? { ...s, text: texts.get(s.id)! } : s)),
    // Shown under the switch, in English like the rest of the app; only once the versions have loaded.
    note: versions !== undefined && !translated ? TEXT.notTranslated : null,
    // A translation: the original's language and title, and the line saying it was translated.
    isTranslation,
    original,
    originalTitle: isTranslation ? originalTitle : null,
    translatedFrom: isTranslation ? TRANSLATED_FROM[reading][original] : null,
    // The text's language, for the page (`lang`), so screen readers pronounce it right.
    lang: reading,
  }
}

export type StoryLanguageState = ReturnType<typeof useStoryLanguage>
