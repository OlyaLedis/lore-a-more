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
