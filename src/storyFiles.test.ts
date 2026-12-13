import { describe, expect, test } from 'vitest'
import { formatStoryFile, parseMeta, parseStoryFile } from './storyFiles'

describe('story files', () => {
  test('a title, then each scene under its id; notes after the id are ignored; paragraphs kept', () => {
    const md = '﻿# Зигфрид на Драконьей скале\r\n\r\n## s1 Тайна скалы\n\nПервый абзац.\n\n\n\nВторой абзац.\n\n{{flag-shots}}\n\n## s2\nКонец.\n'
    expect(parseStoryFile(md)).toEqual({
      title: 'Зигфрид на Драконьей скале',
      scenes: [
        { sceneId: 's1', text: 'Первый абзац.\n\nВторой абзац.\n\n{{flag-shots}}' },
        { sceneId: 's2', text: 'Конец.' },
      ],
    })
  })

  test('formatting and reading back give the same story', () => {
    const file = { title: 'The Giant', scenes: [{ sceneId: 's1', text: 'One.\n\nTwo.' }, { sceneId: 's2-4', text: 'Three.' }] }
    expect(parseStoryFile(formatStoryFile(file))).toEqual(file)
  })

  test('clear errors for broken files', () => {
    expect(() => parseStoryFile('## s1\nText')).toThrow('no title')
    expect(() => parseStoryFile('# T\nStray text\n## s1\nx', 'ru.md')).toThrow('ru.md, line 2: text before the first scene')
    expect(() => parseStoryFile('# T\n## s1\nx\n### Scene 2\ny')).toThrow('line 4: headings are')
    expect(() => parseStoryFile('# T\n')).toThrow('no scenes')
    expect(parseMeta('{"original":"ru","title":"X"}')).toEqual({ original: 'ru', title: 'X' })
    expect(() => parseMeta('{"original":"fr"}')).toThrow('"original" must be')
    expect(() => parseMeta('{oops')).toThrow('not valid JSON')
  })
})
