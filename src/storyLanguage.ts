import { useQuery } from 'convex/react'
import { useState } from 'react'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'

// Reading a story in English, German or Russian (convex/translations.ts). The reader picks a language
// with "Read in: EN · DE · RU" on the story page or in reading mode; the choice is remembered in this
// browser for every story. A story shows the chosen language when it has a stored translation, and its
// original otherwise. Only the story's own words change (title and scenes); the app around it stays
// English for now.

export type StoryLanguage = 'en' | 'de' | 'ru'
const KEY = 'storyplace.storyLanguage'

function remembered(): StoryLanguage | null {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'en' || value === 'de' || value === 'ru' ? value : null
  } catch {
    return null
  }
}

// The note on an automatic translation, and the switch's label, in the language being read.
export const TEXT = {
  en: { readIn: 'Read in', auto: 'Translated automatically — not yet checked.', outdated: 'The original has changed since; this translation is being updated.' },
  de: { readIn: 'Lesen auf', auto: 'Automatisch übersetzt – noch nicht geprüft.', outdated: 'Das Original wurde inzwischen geändert; diese Übersetzung wird aktualisiert.' },
  ru: { readIn: 'Читать на', auto: 'Переведено автоматически — ещё не проверено.', outdated: 'Оригинал с тех пор изменился; перевод обновляется.' },
} as const
export const NAMES = { en: 'English', de: 'Deutsch', ru: 'Русский' } as const

export function useStoryLanguage<S extends { id: string; text: string }>(story: { _id: Id<'stories'>; title: string; scenes: S[]; status?: string } | null | undefined) {
  const published = story?.status === 'approved'
  const available = useQuery(api.translations.available, story && published ? { storyId: story._id } : 'skip')
  const [chosen, setChosenState] = useState<StoryLanguage | null>(remembered)
  const original = available?.find((a) => a.status === 'original')?.language ?? 'en'
  const reading: StoryLanguage = chosen && available?.some((a) => a.language === chosen) ? chosen : original
  const translation = useQuery(
    api.translations.forReader,
    story && published && reading !== original ? { storyId: story._id, language: reading } : 'skip',
  )

  const setChosen = (lang: StoryLanguage) => {
    setChosenState(lang)
    try {
      localStorage.setItem(KEY, lang)
    } catch {
      // Not remembered after this page.
    }
  }

  const texts = new Map((translation?.scenes ?? []).map((s) => [s.sceneId, s.text]))
  return {
    available: available ?? [],
    reading,
    setChosen,
    title: (translation?.title || story?.title) ?? '',
    scenes: (story?.scenes ?? []).map((s) => (texts.has(s.id) ? { ...s, text: texts.get(s.id)! } : s)),
    note: translation ? (translation.needsUpdate ? TEXT[reading].outdated : translation.status === 'auto' ? TEXT[reading].auto : null) : null,
    // The text's language, for the page (`lang`), so screen readers pronounce it right.
    lang: reading,
  }
}

export type StoryLanguageState = ReturnType<typeof useStoryLanguage>

