// "The flag with the shots" (story insert {{flag-shots}}): the words it shows in each story language, and
// the holes in the order they appear, exactly as assets/holes.json lists them (together they draw a 9).
// x and y are the hole picture's left and top edge, w its width, all in % of the flag.
import holes from '../../assets/holes.json'
import type { StoryLanguage } from '../storyLanguage'

export type Hole = { f: string; x: number; y: number; w: number }
export const HOLES: Hole[] = holes

export const FLAG_TEXT: Record<StoryLanguage, { tap: string; again: string; bam: string }> = {
  ru: { tap: 'Нажми на флаг!', again: 'Ещё раз', bam: 'БАМ!' },
  de: { tap: 'Tipp auf die Fahne!', again: 'Nochmal', bam: 'BAM!' },
  en: { tap: 'Tap the flag!', again: 'Again', bam: 'BANG!' },
}
