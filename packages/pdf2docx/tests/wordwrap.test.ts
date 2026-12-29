/**
 * Korean words that a line cuts in two (analyze/wordwrap): put together again on a page that breaks
 * its lines after any syllable, and never on one that breaks them between words.
 */
import { describe, expect, it } from 'vitest'
import { convertPdfToDocx } from '../src'
import { markCutWords, wordGoesOn } from '../src/analyze/wordwrap'
import type { IrPage, Line, PageBlock, Span, TextBlock } from '../src/ir'
import { extractIrDocument } from '../src/pipeline'
import { blockRuns } from '../src/rebuild-pptx/text'
import { buildKoreanPdf, cutAt, setLines, STORY } from './helpers/korean'
import { loadPdfium } from './helpers/wasm'

const textOf = (line: Line): string => line.spans.map((s) => s.text).join('')
const linesOf = (page: IrPage): Line[] =>
  page.blocks.flatMap((b) => (b.kind === 'text' ? b.lines : []))
const extract = async (pages: string[][], options = {}) =>
  extractIrDocument(await buildKoreanPdf(pages), { pdfium: await loadPdfium(), ...options }).irPages

async function docxText(pages: string[][]): Promise<string> {
  const made = await convertPdfToDocx(await buildKoreanPdf(pages), { pdfium: await loadPdfium() })
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(made.docx)
  const xml = await zip.file('word/document.xml')!.async('string')
  const paragraphs = xml
    .split('</w:p>')
    .map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''))
  return paragraphs.filter((p) => p !== '').join(' ')
}

const line = (text: string, over: Partial<Line> = {}, span: Partial<Span> = {}): Line => ({
  spans: [{ text, script: 'hangul', ...span } as Span],
  box: { x0: 0, y0: 0, x1: 100, y1: 10 },
  baseline: 0,
  endsWithHyphen: false,
  ...over,
})
const block = (lines: Line[]): TextBlock => ({ kind: 'text', lines }) as TextBlock
const page = (blocks: PageBlock[], over: Partial<IrPage> = {}): IrPage =>
  ({ blocks, ...over }) as IrPage
/** The marks on lines that stand with a page of the story, broken after any syllable */
function marked(lines: Line[], over: Partial<IrPage> = {}): boolean[] {
  markCutWords(
    page([block(setLines(STORY, 24, 'anywhere').map((t) => line(t))), block(lines)], over),
  )
  return lines.map((l) => l.continuesWord === true)
}

describe('words cut by the end of a line', () => {
  it('are whole again in a Word file, and the others keep their spaces', async () => {
    const lines = setLines(STORY, 30, 'anywhere')
    expect(lines[0]).toMatch(/해마$/)
    expect(lines[1]).toMatch(/^다 /)
    expect(await docxText([lines])).toBe(STORY)
  })

  it('leaves a page alone that breaks between words, at any measure', async () => {
    for (const em of [17, 24, 30, 38]) {
      const lines = setLines(STORY, em, 'words')
      const [first] = await extract([lines])
      expect(linesOf(first!).map(textOf)).toEqual(lines)
      expect(first!.cutsWords).toBeUndefined()
      expect(linesOf(first!).some((l) => l.continuesWord)).toBe(false)
    }
    expect(await docxText([setLines(STORY, 30, 'words')])).toBe(STORY)
  })

  it('judges a page the same whatever pages are read with it', async () => {
    const marks = (p: IrPage) => linesOf(p).map((l) => l.continuesWord === true)
    const cut = setLines(STORY, 23, 'anywhere')
    const whole = setLines(STORY, 23, 'words')
    const alone = [await extract([cut]), await extract([whole])].map(([p]) => marks(p!))
    expect(alone[0]).toContain(true)
    // absolute layout: nothing is stitched, so every line stays on its page
    for (const pages of [
      [cut, whole],
      [whole, cut],
    ]) {
      const read = await extract(pages, { absoluteLayout: true })
      expect(read.map(marks)).toEqual(pages.map((p) => alone[p === cut ? 0 : 1]))
    }
  })

  it('puts a word together over the end of a page', async () => {
    const text = Array<string>(6).fill(STORY).join(' ')
    const lines = setLines(text, 30, 'anywhere')
    const at = cutAt(lines, text, 48) + 1
    const [first, second] = await extract([lines.slice(0, at), lines.slice(at, at + 12)])
    expect(second!.flowsFromPrev).toBe(true)
    const tail = first!.blocks.at(-1) as TextBlock
    const head = tail.lines[tail.stitchedFromLine!]!
    expect(textOf(head)).toBe(lines[at])
    expect(head.continuesWord).toBe(true)
  })
})

describe('which line ends count', () => {
  it('puts together what is cut, in text, cells and footnotes', () => {
    const texts = [0, 1, 2].map(() => [line('아이들은 책갈피를 만들었'), line('다. 그해 여름')])
    const cells = { kind: 'table', rows: [[{ blocks: [block(texts[1]!)] }]] } as PageBlock
    const story = block(setLines(STORY, 24, 'anywhere').map((t) => line(t)))
    markCutWords(
      page([story, block(texts[0]!), cells], {
        footnotes: [{ id: '1', marker: '1', blocks: [block(texts[2]!)] }],
      } as Partial<IrPage>),
    )
    for (const [, next] of texts) expect(next!.continuesWord).toBe(true)
  })

  it.each<[string, Line, Line]>([
    ['a break the author set', line('책갈피를 만들었'), line('다.', { hardBreakBefore: true })],
    ['a hyphen', line('책갈피를 만들었', { endsWithHyphen: true }), line('다.')],
    ['a space that is in the file', line('책갈피를 만들었 '), line('다.')],
    ['a stop', line('책갈피를 만들었.'), line('다음 해')],
    ['Latin letters', line('책갈피를 만들었'), line('and then')],
    [
      'the number of a footnote',
      line('책갈피', {
        spans: [{ text: '책갈피를 만들었' } as Span, { text: '', noteRef: '1' } as Span],
      }),
      line('다.'),
    ],
  ])('not after %s', (_, before, after) => {
    expect(marked([before, after])).toEqual([false, false])
  })

  it('does not take the labels of narrow cells for lines of a page', () => {
    // set letter by letter, one under the other
    const label = [line('각'), line('자')]
    const other = [line('권'), line('현')]
    const p = page([block(label), block(other)])
    markCutWords(p)
    expect(p.cutsWords).toBeUndefined()
  })

  it('knows a word from the rest of the page', () => {
    const cut = () => [line('오늘은 새로 산 배추'), line('김치 두 포기를 담갔다')]
    const onItsOwn = cut()
    expect(marked(onItsOwn)).toEqual([false, false])
    const known = cut()
    expect(marked([...known, line('그 집 배추김치 이야기와 배추김치 노래')])[1]).toBe(true)
    const apart = cut()
    expect(marked([...apart, line('이 배추 저 배추 김치 하나')])[1]).toBe(false)
  })

  it.each<[string, string, string, string[]]>([
    ['a number after its turn', '통계연보 상의 인구수', '나. 1인당 공원 면적', ['가. 사업의 개요']],
    ['one before the next', '통계연보 상의 인구수', '가. 사업의 개요', ['나. 1인당 면적']],
    ['one in brackets', '주4)의 해역', '라) 주5)의 해역', ['다) 주4)의 다른 바다']],
    ['"다." after a noun', '동경 126도 28.59초', '다. 북위 35도', ['나. 북위 34도 바다']],
  ])('keeps %s apart from the word above', (_, before, after, more) => {
    const cut = [line(before), line(after)]
    expect(marked([...cut, ...more.map((t) => line(t))])[1]).toBe(false)
  })

  it.each<[string, string, string, string[]]>([
    ['the end of a sentence', '새 장비가 먼저 시험되었', '다. 터널 안에서', ['나. 시험 방법']],
    ['one in the present', '필요한 사항은 따로 정한', '다. 그 밖의 일은', ['나. 시험 방법']],
    ['a word in open brackets', '새 제도(지난 6월, 임시허', '가)를 두었다', ['나) 시험 방법']],
    ['a request', '그런 말은 절대로 믿지 마', '라. 거의 언제나', ['다. 시험 방법', '마. 비용']],
    ['a letter without its list', '물건을 나누어 준 사용', '자. 그리고 나서', []],
  ])('still puts %s together', (_, before, after, more) => {
    const cut = [line(before), line(after)]
    expect(marked([...cut, ...more.map((t) => line(t))])[1]).toBe(true)
  })

  it('does not begin a page with a number that goes on from the last one', () => {
    const over = (last: string, first: string) =>
      wordGoesOn(page([], { cutsWords: true }), line(last), line(first))
    expect(over('통계연보 상의 인구수', '나. 1인당 공원 면적')).toBe(false)
    expect(over('새 장비가 먼저 시험되었', '다. 터널 안에서')).toBe(true)
  })

  it('asks the page that ends whether its last word goes on', () => {
    const [last, first] = [line('책갈피를 만들었'), line('다. 그해 여름')]
    expect(wordGoesOn(page([], { cutsWords: true }), last, first)).toBe(true)
    expect(wordGoesOn(page([]), last, first)).toBe(false)
    expect(wordGoesOn(page([], { cutsWords: true }), line('나무를'), line('심었다.'))).toBe(false)
  })
})

describe('the texts of a slide table', () => {
  const lines = [line('책갈피를 만들었'), line('다. 그해', { continuesWord: true }), line('여름')]
  const text = (hardBreaks: boolean) =>
    blockRuns(block(lines), 1, { hardBreaks })
      .map((r) => r.text)
      .join('')
  it('has the word whole where its lines are joined, and its lines where they are kept', () => {
    expect(text(false)).toBe('책갈피를 만들었다. 그해 여름')
    expect(text(true)).toBe('책갈피를 만들었\n다. 그해\n여름')
  })
})
