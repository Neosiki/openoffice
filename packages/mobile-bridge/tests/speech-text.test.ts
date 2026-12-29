import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { mainLanguage, type SpeechVoice, voiceFor } from '@genoffice/mobile-bridge/speech'
import { pieceEnd } from '../src/speech/pieces'

/** The pieces of a text, cut as the reader does it. */
function piecesOf(text: string, most: number): string[] {
  const pieces: string[] = []
  for (let from = 0; from < text.length;) {
    const end = pieceEnd(text, from, most)
    pieces.push(text.slice(from, end))
    from = end
  }
  return pieces
}

describe('pieceEnd', () => {
  it('leaves a text that fits alone', () => {
    expect(piecesOf('가나다', 3)).toEqual(['가나다'])
  })

  it.each([
    ['a sentence', '하나 둘, 셋. 넷 다섯, 여섯 일곱', 12, ['하나 둘, 셋.', ' 넷 다섯, 여섯 일곱']],
    ['a clause', '하나 둘 셋, 넷 다섯 여섯', 10, ['하나 둘 셋,', ' 넷 다섯 여섯']],
    ['a word', '하나 둘 셋 넷 다섯', 8, ['하나 둘 셋 ', '넷 다섯']],
    ['a full-width stop', '一二三。四五六七八', 6, ['一二三。', '四五六七八']],
  ])('cuts after %s', (_after, text, most, pieces) => {
    expect(piecesOf(text, most)).toEqual(pieces)
  })

  it('does not take a point in a number for the end of a sentence', () => {
    expect(piecesOf('원주율 3.14159는', 9)).toEqual(['원주율 3.141', '59는'])
  })

  it('keeps a character whole when there is no place to cut', () => {
    expect(piecesOf('가나다라😀마', 5)).toEqual(['가나다라', '😀마'])
    // The accent is a character of its own here.
    expect(piecesOf('abcde\u0301f', 5)).toEqual(['abcd', 'e\u0301f'])
  })

  it('loses nothing and never takes more than allowed', () => {
    const text = '이것은 긴 글입니다. 쉼표, 그리고 😀 그림. '.repeat(40)
    for (const most of [1, 2, 7, 100, 3999]) {
      const pieces = piecesOf(text, most)
      expect(pieces.join('')).toBe(text)
      expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThanOrEqual(most)
    }
  })
})

const voice = (id: string, lang: string, more: Partial<SpeechVoice> = {}): SpeechVoice => ({
  id,
  name: id,
  lang,
  quality: 300,
  preferred: false,
  ...more,
})

describe('voiceFor', () => {
  it('has none for a language that the phone does not speak', () => {
    expect(voiceFor([voice('en', 'en-US')], 'ko', null)).toBeNull()
    expect(voiceFor([], 'ko', null)).toBeNull()
  })

  it('takes the chosen voice for its own language only', () => {
    const voices = [voice('ko-1', 'ko-KR'), voice('ko-2', 'ko-KR'), voice('en', 'en-US')]
    expect(voiceFor(voices, 'ko', 'ko-2')?.id).toBe('ko-2')
    expect(voiceFor(voices, 'en', 'ko-2')?.id).toBe('en')
    expect(voiceFor(voices, 'ko', 'gone')?.id).toBe('ko-1')
  })

  it('goes by the region that the text names', () => {
    const voices = [voice('us', 'en-US', { preferred: true }), voice('gb', 'en-GB')]
    expect(voiceFor(voices, 'en-GB', null)?.id).toBe('gb')
    expect(voiceFor(voices, 'en-AU', null)?.id).toBe('us')
  })

  it('goes by the phone when the text names none', () => {
    const voices = [voice('us', 'en-US'), voice('gb', 'en-GB', { preferred: true })]
    expect(voiceFor(voices, 'en', null)?.id).toBe('gb')
  })

  it('tells the two kinds of Chinese apart, and Cantonese comes last', () => {
    const voices = [
      voice('hk', 'zh-HK', { preferred: true }),
      voice('cn', 'zh-CN'),
      voice('tw', 'zh-TW'),
    ]
    expect(voiceFor(voices, 'zh', null)?.id).toBe('cn')
    expect(voiceFor(voices, 'zh-TW', null)?.id).toBe('tw')
    expect(voiceFor(voices, 'zh-Hant', null)?.id).toBe('tw')
    expect(voiceFor(voices.slice(0, 2), 'zh-TW', null)?.id).toBe('cn')
  })

  it('then takes the better one, and always the same of two alike', () => {
    const voices = [voice('b', 'ko-KR'), voice('a', 'ko-KR'), voice('c', 'ko-KR', { quality: 500 })]
    expect(voiceFor(voices, 'ko', null)?.id).toBe('c')
    expect(voiceFor(voices.slice(0, 2), 'ko', null)?.id).toBe('a')
    expect(voiceFor(voices.slice(0, 2).reverse(), 'ko', null)?.id).toBe('a')
  })

  it('knows the names that older systems use', () => {
    expect(mainLanguage('iw-IL')).toBe('he')
    expect(mainLanguage('in_ID')).toBe('id')
    expect(voiceFor([voice('iw', 'iw-IL')], 'he', null)?.id).toBe('iw')
  })

  it('finds a voice for each language of the app', () => {
    for (const lang of LANGS) {
      expect(voiceFor([voice(lang, lang)], lang, null)?.id).toBe(lang)
    }
  })
})
