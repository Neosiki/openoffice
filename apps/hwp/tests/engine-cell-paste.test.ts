/**
 * What the studio's bridge adds to the engine's two pastes into a cell (studio-plugin/cell-edits.mjs):
 * the lines of the cell follow one another, the pages are divided for the table as it became, and
 * the layout comes to an end. Measured 2026-12-26, against Hangul Office 2024 opening the same
 * file: a table was drawn 280 for 297 px and 323 for 337 px high where the lines lay over one
 * another, and ten lines of HTML in seventeen tables of public forms gave eight documents too few
 * pages. One paste in some hundreds into long cells ended the editor.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  LIST_HEADER,
  PARA_HEADER,
  PARA_TEXT,
  openHwp,
  recordsOf,
  streamOf,
} from '../src/main/hwp5-file'
import { type Bridge, type Step, bridgeOf, documentWithTable } from './table-editor'

const require = createRequire(import.meta.url)
const PARA_LINE_SEG = 69
const LINE_SIZE = 36

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const fixture = (name: string) =>
  new HwpDocument(readFileSync(join(import.meta.dirname, 'fixtures', name)))

interface SavedParagraph {
  text: string
  top: number
  bottom: number
}

/** The paragraphs of the cell that has one beginning with `text`, as the saved document has them. */
function savedCell(doc: HwpDocument, text: string): SavedParagraph[] {
  const section = streamOf(openHwp(doc.exportHwp())!, '/BodyText/Section0')!
  const cells = new Map<number, SavedParagraph[]>()
  let found: SavedParagraph[] | undefined
  let level = 0
  for (const { tag, level: at, body, end } of recordsOf(section)!) {
    if (tag === LIST_HEADER) cells.set(at, [])
    if (tag === PARA_HEADER) {
      level = at
      if (!cells.has(at)) cells.set(at, [])
      cells.get(at)!.push({ text: '', top: 0, bottom: 0 })
    }
    const paragraph = cells.get(level)?.at(-1)
    if (!paragraph) continue
    if (tag === PARA_TEXT) {
      paragraph.text = section.toString('utf16le', body, end).trimEnd()
      if (paragraph.text.startsWith(text)) found = cells.get(level)
    }
    if (tag === PARA_LINE_SEG) {
      const last = end - LINE_SIZE
      paragraph.top = section.readInt32LE(body + 4)
      paragraph.bottom = section.readInt32LE(last + 4) + section.readInt32LE(last + 8)
    }
  }
  return found!
}

/** Every paragraph of a cell is below the one before it. */
function expectInOrder(paragraphs: SavedParagraph[]) {
  const over = paragraphs.filter(({ top }, i) => i > 0 && top < paragraphs[i - 1]!.bottom)
  expect(over).toEqual([])
}

const LONG = '가나다라마바사 아자차카타파하 '.repeat(6).trim()

/** A table whose first cell is wide and its second narrow, each with these paragraphs. */
function wideAndNarrow(wide: string[], narrow: string[]) {
  const { doc, at } = documentWithTable(1, 2)
  const sizes = [16_000, -16_000].map((widthDelta, cellIdx) => ({ cellIdx, widthDelta }))
  doc.resizeTableCells(0, at.ppi, at.ci, JSON.stringify(sizes))
  for (const [cell, lines] of [wide, narrow].entries()) {
    lines.forEach((line, i) => {
      if (i > 0) doc.splitParagraphInCell(0, at.ppi, at.ci, cell, i - 1, lines[i - 1]!.length)
      if (line) doc.insertTextInCell(0, at.ppi, at.ci, cell, i, 0, line)
    })
  }
  const wasm = bridgeOf(doc)
  /** Copies paragraphs of the wide cell and pastes them into one of the narrow. */
  const paste = (from: number, to: number, into: number, offset = 0) => {
    const length = doc.getCellParagraphLength(0, at.ppi, at.ci, 0, to)
    doc.copySelectionInCell(0, at.ppi, at.ci, 0, from, 0, to, length)
    const path = [{ controlIndex: at.ci, cellIndex: 1, cellParaIndex: into }]
    return wasm.pasteInternalInCellByPath(0, at.ppi, JSON.stringify(path), offset)
  }
  return { doc, paste }
}

describe('the lines of a cell after a paste', () => {
  it('follow one another, however many each pasted paragraph takes there', () => {
    const { doc, paste } = wideAndNarrow([`처음 ${LONG}`, `다음 ${LONG}`, '', '끝'], [''])
    paste(0, 3, 0)
    const cell = savedCell(doc, '다음').slice(-4)
    expect(cell.map(({ text }) => text.slice(0, 2))).toEqual(['처음', '다음', '', '끝'])
    expectInOrder(cell)
  })

  it('make room for a paragraph that grew by a word', () => {
    const { doc, paste } = wideAndNarrow([LONG], ['위 ', '아래', '맨 아래'])
    paste(0, 0, 0, 2)
    const cell = savedCell(doc, '아래')
    expect(cell.map(({ text }) => text.slice(0, 2))).toEqual(['위 ', '아래', '맨 '])
    expectInOrder(cell)
  })

  it('go on under what was pasted among them', () => {
    const { doc, paste } = wideAndNarrow([LONG, `둘 ${LONG}`, '셋'], ['가', '나', '다', '라'])
    expect(paste(0, 2, 1, 1)).toMatchObject({ ok: true, cellParaIdx: 3, charOffset: 1 })
    const cell = savedCell(doc, '둘')
    expect(cell.map(({ text }) => text.slice(0, 2))).toEqual([
      '가',
      '나가',
      '둘 ',
      '셋',
      '다',
      '라',
    ])
    expectInOrder(cell)
  })
})

describe('a paste into a table inside a cell', () => {
  // the cell that holds the inner table: fifteen paragraphs and the table itself
  const HOLDER = 9
  const inner = (cellIndex: number): Step[] => [
    { controlIndex: 0, cellIndex: HOLDER, cellParaIndex: 3 },
    { controlIndex: 0, cellIndex, cellParaIndex: 0 },
  ]

  function pasteHolder(wasm: Bridge, doc: HwpDocument, cell: number) {
    const last = doc.getCellParagraphCount(0, 2, 0, HOLDER) - 1
    const length = doc.getCellParagraphLength(0, 2, 0, HOLDER, last)
    doc.copySelectionInCell(0, 2, 0, HOLDER, 0, 0, last, length)
    return wasm.pasteInternalInCellByPath(0, 2, JSON.stringify(inner(cell)), 0)
  }

  it('comes to an end where its rows go over a page', () => {
    const doc = fixture('nested-form.hwp')
    const wasm = bridgeOf(doc)
    expect(pasteHolder(wasm, doc, 23)).toMatchObject({ ok: true, cellParaIdx: 14 })
    expect(doc.pageCount()).toBe(3)
    const again = new HwpDocument(doc.exportHwp())
    expect(again.pageCount()).toBe(3)
  })

  it('does so in an edit of several steps too', () => {
    const doc = fixture('nested-form.hwp')
    const wasm = bridgeOf(doc)
    wasm.runInBatch(() => [22, 23].forEach((cell) => pasteHolder(wasm, doc, cell)))
    expect(doc.pageCount()).toBeGreaterThan(2)
    expect(doc.getCellParagraphCountByPath(0, 2, JSON.stringify(inner(22)))).toBe(15)
  })
})

describe('HTML pasted into a cell', () => {
  const pasteLines = (doc: HwpDocument, ppi: number, count: number, controlIndex = 0) => {
    const html = Array.from({ length: count }, (_, i) => `<p>${i + 1}째 줄</p>`).join('')
    const path = [{ controlIndex, cellIndex: 0, cellParaIndex: 0 }]
    return bridgeOf(doc).pasteHtmlInCellByPath(0, ppi, JSON.stringify(path), 0, html)
  }

  it.each([
    ['nested-depth3.hwp', 1, 12, 3],
    ['shape-in-cell-letter.hwp', 7, 30, 2],
  ])('divides the pages for the table that grew (%s)', (name, ppi, lines, pages) => {
    const doc = fixture(name)
    expect(doc.pageCount()).toBe(1)
    expect(pasteLines(doc, ppi, lines)).toMatchObject({ ok: true, cellParaIdx: lines - 1 })
    expect(doc.pageCount()).toBe(pages)
    expect(new HwpDocument(doc.exportHwp()).pageCount()).toBe(pages)
  })

  it('goes into a text box as well', () => {
    const doc = fixture('textbox-table.hwp')
    const box = JSON.stringify([{ controlIndex: 2, cellIndex: 0, cellParaIndex: 0 }])
    const before = doc.getCellParagraphCountByPath(0, 0, box)
    expect(pasteLines(doc, 0, 3, 2)).toMatchObject({ ok: true })
    expect(doc.getCellParagraphCountByPath(0, 0, box)).toBe(before + 2)
  })
})
