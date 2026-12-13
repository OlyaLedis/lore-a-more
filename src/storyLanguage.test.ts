import { describe, expect, test } from 'vitest'
import { phoneLanguage, pickVersion, TRANSLATED_FROM } from './storyLanguage'

const version = (language: 'ru' | 'de' | 'en', isOriginal = false) => ({ language, isOriginal, title: language, scenes: [] })

describe('story language', () => {
  test('the first time, the phone decides: ru → RU, de → DE, anything else → EN', () => {
    expect(phoneLanguage(['ru-RU', 'en'])).toBe('ru')
    expect(phoneLanguage(['de-AT'])).toBe('de')
    expect(phoneLanguage(['uk-UA', 'ru'])).toBe('en')
    expect(phoneLanguage(['fr'])).toBe('en')
    expect(phoneLanguage([])).toBe('en')
  })

  test('the chosen language when the story has it; else the original, marked not translated', () => {
    const files = [version('ru', true), version('en')]
    expect(pickVersion('en', 'en', files)).toMatchObject({ reading: 'en', translated: true, version: { language: 'en' } })
    expect(pickVersion('ru', 'en', files)).toMatchObject({ reading: 'ru', translated: true })
    expect(pickVersion('de', 'en', files)).toMatchObject({ reading: 'ru', original: 'ru', translated: false, version: { language: 'ru' } })
  })

  test("a story without files is its own text in its own language", () => {
    expect(pickVersion('en', 'en', [])).toEqual({ reading: 'en', original: 'en', translated: true, version: null })
    expect(pickVersion('de', 'en', [])).toEqual({ reading: 'en', original: 'en', translated: false, version: null })
    // Files without the story's own language still count it.
    expect(pickVersion('en', 'en', [version('de')])).toEqual({ reading: 'en', original: 'en', translated: true, version: null })
  })

  test('the line under a translation is in the language read and names the original', () => {
    expect(TRANSLATED_FROM.de.ru).toBe('Automatisch aus dem Russischen übersetzt.')
    expect(TRANSLATED_FROM.ru.en).toBe('Автоматически переведено с английского.')
    expect(TRANSLATED_FROM.en.ru).toBe('Translated automatically from Russian.')
  })
})
