/**
 * The words a figure writes into the document, in each of the 22 document
 * languages, and the check that finds the example notice in any of them.
 */
import { describe, expect, it } from 'vitest'
import {
  hasInfographicSampleNotice,
  INFOGRAPHIC_PHRASE_LANGS,
  INFOGRAPHIC_PHRASES,
  infographicPhraseForm,
} from '../src/infographics/index'

const LANGS = [
  'en',
  'ko',
  'ja',
  'zh',
  'zh-TW',
  'fr',
  'de',
  'es',
  'th',
  'id',
  'ru',
  'ar',
  'pt',
  'it',
  'pl',
  'cs',
  'nl',
  'ms',
  'he',
  'hi',
  'vi',
  'tr',
]

describe('the phrase table', () => {
  it('holds the same phrases for each of the 22 languages', () => {
    expect([...INFOGRAPHIC_PHRASE_LANGS].sort()).toEqual([...LANGS].sort())
    expect(Object.keys(INFOGRAPHIC_PHRASES).sort()).toEqual([...LANGS].sort())
    const keys = Object.keys(INFOGRAPHIC_PHRASES.en).sort()
    for (const lang of INFOGRAPHIC_PHRASE_LANGS) {
      expect(Object.keys(INFOGRAPHIC_PHRASES[lang]).sort(), lang).toEqual(keys)
      for (const value of Object.values(INFOGRAPHIC_PHRASES[lang]))
        expect(value.trim().length, lang).toBeGreaterThan(0)
    }
    expect(INFOGRAPHIC_PHRASES.ko.sample).toBe('예시 자료 – 실제 수치가 아닙니다')
    expect(INFOGRAPHIC_PHRASES.en.source).toBe('Source')
  })

  it('compares in one form: compatibility characters folded, whitespace collapsed', () => {
    expect(infographicPhraseForm('  Ａ  b\n\tc  ')).toBe('A b c')
  })
})

describe('hasInfographicSampleNotice', () => {
  it.each(LANGS)('finds the example notice of %s inside other text', (lang) => {
    const notice = INFOGRAPHIC_PHRASES[lang as keyof typeof INFOGRAPHIC_PHRASES].sample
    expect(hasInfographicSampleNotice(notice)).toBe(true)
    // spread over lines and runs of spaces, as a slide's text box may hold it
    const loose = notice.replace(/ /g, ' \n  ')
    expect(hasInfographicSampleNotice(`Sales 2024\n${loose}\n12 / 15`)).toBe(true)
  })

  it('finds a notice written with compatibility characters', () => {
    const wide = INFOGRAPHIC_PHRASES.en.sample.replace('E', 'Ｅ')
    expect(hasInfographicSampleNotice(wide)).toBe(true)
  })

  it('finds nothing in ordinary text, a source line or a cut-off notice', () => {
    expect(hasInfographicSampleNotice('')).toBe(false)
    expect(hasInfographicSampleNotice('Sales by region, 2024: Seoul 45, Busan 25')).toBe(false)
    expect(hasInfographicSampleNotice(`${INFOGRAPHIC_PHRASES.ko.source}: 보고서`)).toBe(false)
    expect(hasInfographicSampleNotice('Example data')).toBe(false)
    expect(hasInfographicSampleNotice('예시 자료')).toBe(false)
  })
})
