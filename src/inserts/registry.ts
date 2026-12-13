import { lazy, type ComponentType } from 'react'
import type { StoryLanguage } from '../storyLanguage'

// Every story insert by its marker name: {{flag-shots}} in a story shows INSERTS['flag-shots'].
// Each one gets the language the story is read in and shows its own words in it.
export type InsertProps = { language: StoryLanguage; dark?: boolean }

export const INSERTS: Record<string, ComponentType<InsertProps>> = {
  // "The Nine in the Weathervane": shoot the nine into the flag.
  'flag-shots': lazy(() => import('./FlagShots').then((m) => ({ default: m.FlagShots }))),
}
