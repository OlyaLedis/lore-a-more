import type { ComponentType } from 'react'
import type { StoryLanguage } from '../storyLanguage'

// Every story insert by its marker name: {{flag-shots}} in a story shows INSERTS['flag-shots'].
// Each one gets the language the story is read in and shows its own words in it.
export type InsertProps = { language: StoryLanguage; dark?: boolean }

export const INSERTS: Record<string, ComponentType<InsertProps>> = {}
