/**
 * Sentences for reading aloud. Every case is held to the same answer with the
 * web view's Intl.Segmenter and with the rules older web views fall back to.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { splitSentences } from '../src/renderer/editors/pdf/flow'

const pieces = (text: string, lang?: string) =>
  splitSentences(text, lang).map((r) => text.slice(r.start, r.end))

const CASES: { name: string; lang?: string; sentences: string[] }[] = [
  {
    name: 'Korean, and numbers with a period inside',
    lang: 'ko',
    sentences: [
      '지구에서 증발하는 물의 약 3.1%는 호수에서 나온다.',
      '자세한 것은 4.2 절을 보라.',
      '값은 1,000.5원이다.',
      '끝이다.',
    ],
  },
  {
    name: 'Korean dates, numbered names and quotations the sentence goes on after',
    lang: 'ko',
    sentences: [
      '시행일은 2026. 12. 25.이다.',
      '그림 4. 물의 순환을 보라.',
      '"비가 온다."고 말했다.',
      '"비가 온다." 하고 말했다.',
      '(참고: 표 2. 결과) 끝.',
    ],
  },
  {
    name: 'numbers and letters of a list',
    lang: 'ko',
    sentences: ['1. 증발이란 무엇인가?', '2. 응결이란 무엇인가?', '가. 목적을 쓴다.'],
  },
  {
    name: 'English titles, initials and abbreviations',
    lang: 'en',
    sentences: [
      'Dr. Kim met Prof. Lee at 3.1 km.',
      '"Stop!" he said.',
      'Then J. K. Rowling left for the U.S. Army.',
      'See Fig. 3 for details, e.g. The curve.',
      'Visit www.example.com now.',
      'OK?',
    ],
  },
  {
    name: 'an opening quote goes with the sentence it opens',
    lang: 'en',
    sentences: ['It rained.', '“Is it over?”', 'She asked.', '(No one knew.)'],
  },
  { name: 'Hindi', lang: 'hi', sentences: ['मैं घर गया।', 'वह आया।'] },
  { name: 'Arabic', lang: 'ar', sentences: ['هل أنت هنا؟', 'نعم أنا هنا.'] },
]

/** languages written without spaces between sentences */
const UNSPACED: typeof CASES = [
  {
    name: 'Japanese',
    lang: 'ja',
    sentences: ['「行く。」と彼は言った。', '約3.1%は湖から来る。', '本当？', 'はい！'],
  },
  {
    name: 'Chinese',
    lang: 'zh',
    sentences: ['他走了。', '我也走了！', '真的吗？', '约3.1%来自湖泊。'],
  },
]

const native = (Intl as { Segmenter?: unknown }).Segmenter

describe.each([
  ['with Intl.Segmenter', true],
  ['without Intl.Segmenter', false],
])('splitSentences %s', (_name, has) => {
  beforeEach(() => {
    if (!has) (Intl as { Segmenter?: unknown }).Segmenter = undefined
  })
  afterEach(() => {
    ;(Intl as { Segmenter?: unknown }).Segmenter = native
  })

  it.each(CASES)('$name', ({ lang, sentences }) => {
    expect(pieces(sentences.join(' '), lang)).toEqual(sentences)
  })

  it.each(UNSPACED)('$name', ({ lang, sentences }) => {
    expect(pieces(sentences.join(''), lang)).toEqual(sentences)
  })

  it('ends a sentence where the author broke the line', () => {
    expect(pieces('1.3 이동\n구름은 움직인다. 비가 온다')).toEqual([
      '1.3 이동',
      '구름은 움직인다.',
      '비가 온다',
    ])
  })

  it('keeps a row of marks with the sentence before it', () => {
    expect(pieces('식물이 움직인다…  ★ ★ ★')).toEqual(['식물이 움직인다…  ★ ★ ★'])
  })

  it('gives the whole of a text without an end, and nothing for no text', () => {
    expect(pieces('제목만 있는 줄')).toEqual(['제목만 있는 줄'])
    expect(splitSentences('')).toEqual([])
    expect(splitSentences('  \n ')).toEqual([])
  })

  it('takes a language it does not know', () => {
    expect(pieces('One. Two.', 'not a language')).toEqual(['One.', 'Two.'])
  })
})

it('has Intl.Segmenter here, so both ways were tried', () => {
  expect(typeof native).toBe('function')
})
