import { describe, expect, test } from 'vitest'
import { insertName, insertsIn, stripInserts } from '../convex/inserts'
import { readingScenes } from '../convex/readingScenes'
import { layoutScene } from './sceneLayout'

describe('story inserts', () => {
  test('a marker alone on its line is an insert; anywhere else it is just text', () => {
    expect(insertName('{{flag-shots}}')).toBe('flag-shots')
    expect(insertName('See {{flag-shots}} here')).toBeNull()
    expect(insertsIn('One.\n{{flag-shots}}\nTwo. {{not-this}}')).toEqual(['flag-shots'])
  })

  test('the story page gets an insert block where the marker is, even without blank lines around it', () => {
    const blocks = layoutScene('First paragraph.\n{{flag-shots}}\nSecond paragraph.', 1)
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'insert', 'text', 'picture'])
    expect(blocks[1]).toMatchObject({ kind: 'insert', name: 'flag-shots' })
  })

  test('recording and listening read the text without markers', () => {
    expect(stripInserts('One.\n\n{{flag-shots}}\n\nTwo.')).toBe('One.\n\nTwo.')
    expect(readingScenes([{ text: '{{flag-shots}}', illustrations: [] }, { text: 'Words.\n{{flag-shots}}', illustrations: [] }])).toEqual([
      { sceneIndex: 1, text: 'Words.', picture: null },
    ])
  })
})

describe('the flag-shots insert', () => {
  test('its holes come strictly in the order of assets/holes.json, and its words follow the story language', async () => {
    const json = (await import('../assets/holes.json')).default
    const { HOLES, FLAG_TEXT } = await import('./inserts/flagShotsText')
    expect(HOLES).toEqual(json)
    expect(HOLES.map((h) => h.f)).toEqual(['hole5.png', 'hole4.png', 'hole1.png', 'hole2.png', 'hole3.png', 'hole6.png', 'hole7.png', 'hole8.png', 'hole3.png', 'hole9.png'])
    expect(FLAG_TEXT.ru).toEqual({ tap: 'Нажми на флаг!', again: 'Ещё раз', bam: 'БАМ!' })
    expect(FLAG_TEXT.de).toEqual({ tap: 'Tipp auf die Fahne!', again: 'Nochmal', bam: 'BAM!' })
    expect(FLAG_TEXT.en).toEqual({ tap: 'Tap the flag!', again: 'Again', bam: 'BANG!' })
  })

  test('{{flag-shots}} is a known insert', async () => {
    const { INSERTS } = await import('./inserts/registry')
    expect(INSERTS['flag-shots']).toBeDefined()
  })
})
