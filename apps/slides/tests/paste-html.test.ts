// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readPastedHtml } from '../src/renderer/paste-html'
import pasted from './fixtures/pasted-html.json'

/** What the programs put on the clipboard; what is expected of it is what PowerPoint made of the same */
const copied = pasted as Record<'web' | 'webTable' | 'sheet' | 'word' | 'lines', string>

const read = (html: string) => readPastedHtml(html)!
const lines = (html: string) => read(html).paragraphs.map((p) => p.runs.map((r) => r.text).join(''))

describe('text copied from a page', () => {
  it('keeps bold, italics and links, and leaves the face, the size and the colour to the deck', () => {
    const { paragraphs, tables } = read(copied.web)
    expect(tables).toEqual([])
    expect(paragraphs[0]!.runs).toEqual([
      expect.objectContaining({ text: '제목 글', bold: true, italic: false }),
    ])
    const marks = paragraphs[1]!.runs.map((r) => [r.text, r.bold, r.italic, r.underline, r.link])
    expect(marks).toEqual([
      ['보통 글 ', false, false, false, undefined],
      ['굵게', true, false, false, undefined],
      [' ', false, false, false, undefined],
      ['기울임', false, true, false, undefined],
      [' ', false, false, false, undefined],
      ['링크', false, false, false, { kind: 'url', url: 'https://example.com/a' }],
      [' ', false, false, false, undefined],
      ['빨강 큰 글', false, false, false, undefined],
    ])
    for (const run of paragraphs.flatMap((p) => p.runs)) expect(run).not.toHaveProperty('color')
  })

  it('has the lists as lists, a list in a list a level deeper', () => {
    const items = read(copied.web).paragraphs.slice(2)
    expect(items.map((p) => [p.runs[0]!.text, p.level, p.bullet])).toEqual([
      ['하나', 0, 'char'],
      ['둘째 단계', 1, 'char'],
      ['둘', 0, 'char'],
      ['첫째', 0, 'number'],
      ['둘째', 0, 'number'],
    ])
  })

  it('has a paragraph for each block, and a break for a break inside one', () => {
    expect(lines(copied.lines)).toEqual([
      '첫 줄',
      '둘째 줄\n셋째 줄',
      '가운데 줄',
      '인용',
      '코드  두 칸',
      '',
      '빈 줄 뒤',
    ])
  })

  it('takes the list items of Word for list items, without the marks written before them', () => {
    const { paragraphs } = read(copied.word)
    expect(paragraphs.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([
      '워드 제목',
      '보통 글 굵은 빨강',
      '글머리 하나',
      '둘째 단계',
    ])
    expect(paragraphs.map((p) => [p.level, p.bullet])).toEqual([
      [0, undefined],
      [0, undefined],
      [0, 'char'],
      [1, 'char'],
    ])
  })

  it('is no more than its words where the page only styles them', () => {
    expect(
      lines('<meta charset="utf-8"><span style="color:red">한 줄뿐인 <b>글</b></span>'),
    ).toEqual(['한 줄뿐인 글'])
    expect(lines('<div>\n  <div><p>가</p></div>\n  <p>나</p>\n</div>')).toEqual(['가', '나'])
    expect(lines('<p>안<script>alert(1)</script>녕</p>')).toEqual(['안녕'])
  })

  it('a link that would run something is no link', () => {
    const run = read('<a href="javascript:alert(1)">여기</a>').paragraphs[0]!.runs[0]!
    expect(run).not.toHaveProperty('link')
  })
})

describe('a copied table', () => {
  it('of a spreadsheet keeps its widths, heights, fills, lines and alignment', () => {
    const { tables, paragraphs } = read(copied.sheet)
    expect(paragraphs).toEqual([])
    const [table] = tables
    expect(table!.colWidthsPt).toEqual([92, 48, 48])
    expect(table!.rowHeightsPt).toEqual([16.5, 16.5, 16.5])
    const [head, sales, cost] = table!.cells
    expect(head!.map((c) => c.fillColor)).toEqual(['#FFE699', '#FFE699', '#FFE699'])
    expect(head![0]!.paragraphs[0]!.runs[0]).toEqual({
      text: '항목',
      bold: true,
      fontSize: 11,
      fontFamily: '맑은 고딕',
      color: '#000000',
    })
    expect(sales!.map((c) => c.paragraphs[0]!.align)).toEqual([undefined, 'right', 'right'])
    expect(sales![1]!.paragraphs[0]!.runs[0]!.text).toBe('1,200.0')
    expect(cost![0]!.paragraphs[0]!.runs[0]!.color).toBe('#C00000')
    // the sheet names three of the four, and the fourth is none
    expect(head![0]!.marginsEmu).toEqual({ l: 9525, t: 9525, r: 9525, b: 0 })
    // a sheet states the line between two cells on one of them: both have it
    const thin = { color: '#000000', widthEmu: 6350 }
    for (const cell of table!.cells.flat())
      expect(cell.lines).toEqual({ l: thin, r: thin, t: thin, b: thin })
  })

  it('of a page says nothing of the size the deck gives its text, and spans what it spans', () => {
    const [table] = read(copied.webTable).tables
    expect(table!.colWidthsPt).toEqual([null, null])
    const [head, merged, last] = table!.cells
    expect(head![0]).toMatchObject({ fillColor: '#FFE699' })
    expect(head![0]!.paragraphs[0]!.runs[0]).not.toHaveProperty('fontSize')
    expect(merged![0]).toMatchObject({ gridSpan: 2 })
    expect(merged![0]!.paragraphs[0]!.align).toBe('center')
    expect(merged![1]).toMatchObject({ hMerge: true, paragraphs: [] })
    expect(last![0]!.paragraphs[0]!.runs[0]).toMatchObject({ text: '가', bold: true })
    expect(last![1]!.paragraphs[0]!.runs[0]).toMatchObject({ text: '1,234', color: '#C00000' })
  })

  it('with text around it is a table and a text', () => {
    const { tables, paragraphs } = read(`<p>앞 글</p>${copied.webTable}<p>뒤 글</p>`)
    expect(tables).toHaveLength(1)
    expect(paragraphs.map((p) => p.runs[0]!.text)).toEqual(['앞 글', '뒤 글'])
  })

  it('covers the cells below the one that spans them', () => {
    const [table] = read(
      '<table><tr><td rowspan=2 colspan=2>가</td><td>나</td></tr><tr><td>다</td></tr></table>',
    ).tables
    expect(table!.cells.map((row) => row.map((c) => [!!c.hMerge, !!c.vMerge]))).toEqual([
      [
        [false, false],
        [true, false],
        [false, false],
      ],
      [
        [false, true],
        [true, true],
        [false, false],
      ],
    ])
  })

  it('that only lays out a page is its text', () => {
    const page = '<table><tr><td><table><tr><td>가</td><td>나</td></tr></table></td></tr></table>'
    expect(read(page).tables).toHaveLength(1)
    expect(read('<table><tr><td><p>하나</p><p>둘</p></td></tr></table>')).toMatchObject({
      tables: [],
      paragraphs: [{ runs: [{ text: '하나' }] }, { runs: [{ text: '둘' }] }],
    })
  })
})

it('a copied picture has nothing in it to read', () => {
  expect(
    readPastedHtml('<html><body><img src="https://example.com/a.png" alt="그림"></body></html>'),
  ).toBeNull()
  expect(readPastedHtml('')).toBeNull()
})
