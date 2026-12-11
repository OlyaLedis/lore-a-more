import { useSearchParams } from 'react-router-dom'

// A story's first letter as a drop cap, about three lines tall (`.drop-cap` in index.css), on the first
// paragraph of the first scene with text (below an opening picture, if there is one), on the story page and
// in reading mode. Only the letter's look changes: the text is the same, so screen readers and search read
// the word as usual.
//
// PREVIEW ONLY: `?dropcap=orange` shows it in the accent colour and `?dropcap=none` without it, to compare.
// Remove the switch once a style is chosen.
export type DropCapStyle = 'plain' | 'orange' | 'none'

export function useDropCapStyle(): DropCapStyle {
  const [params] = useSearchParams()
  const chosen = params.get('dropcap')
  return chosen === 'orange' || chosen === 'none' ? chosen : 'plain'
}

export function dropCapClass(style: DropCapStyle) {
  if (style === 'none') return ''
  return style === 'orange' ? 'drop-cap drop-cap-accent' : 'drop-cap'
}
