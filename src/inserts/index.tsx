import { Suspense } from 'react'
import { INSERTS, type InsertProps } from './registry'

// Interactive inserts in a story's text. A story marks the spot with its name on a line of its own, such
// as {{flag-shots}}, the same in all three language versions (convex/inserts.ts). Each insert is a
// component that gets the language the story is being read in and shows its own words in it; nothing
// inside an insert switches language by itself.
//
// To add one: write its component in this folder (with its words for ru, de and en) and add a line to
// INSERTS in registry.ts. A marker with no insert of that name shows nothing.

export function StoryInsert({ name, language, dark = false }: { name: string } & InsertProps) {
  const Insert = INSERTS[name]
  if (!Insert) {
    if (import.meta.env.DEV) console.warn(`No story insert called "${name}" (src/inserts/index.tsx).`)
    return null
  }
  return (
    <div className="my-8" data-insert={name}>
      <Suspense fallback={null}>
        <Insert language={language} dark={dark} />
      </Suspense>
    </div>
  )
}
