/**
 * Korean words across the end of a line: which of a page's line breaks stand within a word. The
 * texts are set to a measure here and broken in both ways, so what is right is known.
 */
import { describe, expect, it } from 'vitest'
import { markCutWords, wordsGoOn } from '../../../packages/pdf2docx/src/analyze/wordwrap'
import type { IrPage, Line, TextBlock } from '../../../packages/pdf2docx/src/ir'
import type { PageFrame } from '../../../packages/pdf-structure/src/writeback/pdfium'
import {
  flowText,
  PageLetters,
  type LinePlaces,
} from '../src/renderer/editors/pdf/flow/engine/lines'

const PAPER = [
  '물은 온도에 따라 고체, 액체, 기체로 모습을 바꾼다. 얼음을 가열하면 온도가 점점 올라가다가 녹기 시작하고, 얼음이 모두 녹을 때까지 온도는 더 올라가지 않는다. 이때 가한 열은 물 분자 사이의 결합을 느슨하게 만드는 데 쓰인다. 물이 끓을 때에도 같은 일이 일어난다. 이처럼 상태가 바뀌는 동안 드나드는 열을 숨은열이라고 한다.',
  '조선 후기에는 농업 기술이 발달하면서 생산량이 크게 늘었다. 모내기법이 널리 퍼져 적은 일손으로도 넓은 땅을 경작할 수 있게 되었고, 벼와 보리를 번갈아 심는 이모작도 가능해졌다. 넉넉해진 농민 가운데 일부는 새로운 지주로 성장했지만, 많은 농민은 땅을 잃고 도시나 광산으로 떠나 품을 팔아야 했다. 장시가 전국으로 늘어나면서 상업도 함께 발달하였다.',
  '학부모님 안녕하십니까. 우리 학교는 학생들이 책과 가까워지도록 돕기 위해 다음과 같이 독서 행사를 마련하였습니다. 참가를 바라는 학생은 신청서를 써서 담임 선생님께 내 주시기 바랍니다. 행사 당일에는 학부모님께서도 함께 참여하실 수 있으며, 자세한 내용은 학교 누리집에서 확인하실 수 있습니다.',
]

const HANGUL = /[가-힣]/
const wide = (c: string) => (HANGUL.test(c) ? 1 : c === ' ' ? 0.35 : 0.55)

interface Broken {
  line: string
  /** the word goes on in the next line; null: the paragraph ends */
  goesOn: boolean | null
}

/** After any letter, as textbooks do; a mark does not begin a line. */
function anywhere(text: string, measure: number): Broken[] {
  const out: Broken[] = []
  let [x, line] = [0, '']
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (x + wide(c) > measure && !'.,'.includes(c)) {
      out.push({ line: line.trimEnd(), goesOn: c !== ' ' && text[i - 1] !== ' ' })
      ;[x, line] = [0, '']
      if (c === ' ') continue
    }
    line += c
    x += wide(c)
  }
  return [...out, { line, goesOn: null }]
}

/** Between words only */
function betweenWords(text: string, measure: number): Broken[] {
  const out: Broken[] = []
  let line = ''
  const size = (s: string) => [...s].reduce((n, c) => n + wide(c), 0)
  for (const word of text.split(' ')) {
    if (line && size(`${line} ${word}`) > measure) {
      out.push({ line, goesOn: false })
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return [...out, { line, goesOn: null }]
}

const breaksOf = (page: Broken[]) =>
  page.flatMap(({ line, goesOn }, i) =>
    goesOn === null ? [] : [{ before: line, after: page[i + 1]!.line, goesOn }],
  )

describe('the line breaks of a Korean page', () => {
  const MEASURES = [18, 22, 26, 30, 34, 38]

  it('are told apart where a line may end within a word', () => {
    let [right, spaced, all] = [0, 0, 0]
    for (const measure of MEASURES) {
      const page = PAPER.flatMap((text) => anywhere(text, measure))
      const breaks = breaksOf(page)
      wordsGoOn(
        page.map(({ line }) => line),
        breaks,
      ).forEach((said, i) => {
        const { before, after, goesOn } = breaks[i]!
        if (!HANGUL.test(before.at(-1)!) || !HANGUL.test(after[0]!)) return
        all++
        right += Number(said === goesOn)
        spaced += Number(!goesOn)
      })
    }
    expect(all).toBeGreaterThan(80)
    // A space each time, as before, was right for this share.
    expect(spaced / all).toBeLessThan(0.45)
    expect(right / all).toBeGreaterThan(0.78)
  })

  it('are left alone where lines end between words, on whole pages and on short ones', () => {
    for (const measure of MEASURES) {
      for (const texts of [PAPER, ...PAPER.map((text) => [text])]) {
        const page = texts.flatMap((text) => betweenWords(text, measure))
        const said = wordsGoOn(
          page.map(({ line }) => line),
          breaksOf(page),
        )
        expect(said).not.toContain(true)
      }
    }
  })

  it('are looked at only between two syllables', () => {
    const at = (before: string, after: string) => wordsGoOn([before, after], [{ before, after }])
    expect(at('새로운 정책을 추', '진하는 까닭')).toEqual([true])
    expect(at('새로운 정책을 추.', '진하는 까닭')).toEqual([false])
    expect(at('새로운 정책을 12', '진하는 까닭')).toEqual([false])
    expect(at('the end of', 'a line')).toEqual([false])
    expect(at('', '진하는')).toEqual([false])
    expect(wordsGoOn([], [])).toEqual([])
  })

  it('takes a word that the page has elsewhere for a whole one', () => {
    const line = '그 학교 교육 과정 안에서 교육 과정 이야기를 나눈다'
    const at = { before: '우리가 만든 교육', after: '과정 이야기' }
    const cut = { before: '새로운 하', after: '였다 그리고' }
    expect(wordsGoOn([line, line], [at, cut, cut])).toEqual([false, true, true])
  })
})

describe('the text of a paragraph', () => {
  const lineOf = (text: string, over: Partial<Line['spans'][number]> = {}): Line => {
    const box = { x0: 0, y0: 0, x1: 100, y1: 10 }
    return {
      spans: [
        {
          text,
          box,
          fontSize: 10,
          fontFamily: '',
          bold: false,
          italic: false,
          color: '000000',
          dir: 'ltr',
          script: 'hangul',
          ...over,
        },
      ],
      box,
      baseline: 2,
      endsWithHyphen: false,
    } as Line
  }
  const frame = {
    rotation: 0,
    toUser: (x: number, y: number) => [x, y],
    rectToUser: (r: unknown) => r,
  } as unknown as PageFrame
  /** The places on a page of these texts, whose cut words are marked */
  const places = (texts: Line[][]): LinePlaces => {
    markCutWords({ blocks: texts.map((lines) => ({ kind: 'text', lines }) as TextBlock) } as IrPage)
    return { frame, letters: new PageLetters([]), noteMarker: () => '1' }
  }

  it('has no space within a word, and every line, mark and note where it was', () => {
    const lines = [
      lineOf('새로운 정책을 추'),
      lineOf('진하는 까닭과 행사를'),
      lineOf('알리는 글을 보', { bold: true }),
      lineOf('냈다'),
    ]
    lines[3]!.spans.push({ ...lines[3]!.spans[0]!, text: ' ', noteRef: 'n1' })
    const out = flowText(lines, places([lines]))
    expect(out.text).toBe('새로운 정책을 추진하는 까닭과 행사를 알리는 글을 보냈다')
    expect(out.lines.map(({ start, end }) => out.text.slice(start, end))).toEqual([
      '새로운 정책을 추',
      '진하는 까닭과 행사를',
      '알리는 글을 보',
      '냈다',
    ])
    expect(out.marks!.map(({ start, end }) => out.text.slice(start, end))).toEqual([
      '알리는 글을 보',
    ])
    expect(out.notes).toEqual([{ at: out.text.length, marker: '1' }])
  })

  it('keeps a space that is in the file, and a break the author made', () => {
    const linesOf = (...texts: string[]) => texts.map((text) => lineOf(text))
    const kept = linesOf('새로운 정책을 추 ', '진하는 글을 보', '냈고 행사를 알', '렸다')
    expect(flowText(kept, places([kept])).text).toBe(
      '새로운 정책을 추 진하는 글을 보냈고 행사를 알렸다',
    )
    const broken = linesOf('새로운 정책을 추', '진하는 글을 보', '냈고 행사를 알', '렸다')
    broken[2]!.hardBreakBefore = true
    expect(flowText(broken, places([broken])).text).toBe(
      '새로운 정책을 추진하는 글을 보\n냈고 행사를 알렸다',
    )
  })
})
