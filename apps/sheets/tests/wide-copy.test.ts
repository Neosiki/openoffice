/** What a copy of a great many cells puts on the clipboard. */
import { CellValueType } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { heldCells } from '../src/renderer/held-cells'
import {
  clipboardText,
  copiedCells,
  lastContentRow,
  lateCells,
  type CopySource,
} from '../src/renderer/wide-copy'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

const RANGE = span(0, 5, 0, 1)

async function open() {
  book = await openBook({
    styles: { pct: { n: { pattern: '0%' } }, bold: { bl: 1 } },
    sheets: [
      {
        id: 's1',
        name: 'S',
        rows: 20,
        cell: (row, column) => {
          if (column === 0) {
            return [
              { v: 'a<b>&c', t: CellValueType.STRING },
              { v: 0.25, t: CellValueType.NUMBER, s: 'pct' },
              { v: 'two\nlines', t: CellValueType.STRING },
              { v: 1, t: CellValueType.BOOLEAN },
              { v: 'joined', t: CellValueType.STRING, s: 'bold' },
              { v: 'b', t: CellValueType.STRING, s: 'bold' },
            ][row]
          }
          return undefined
        },
        formulas: [{ column: 1, row: 1, count: 1, text: '=A2*2' }],
        merges: [span(4, 4, 0, 1)],
      },
    ],
  })
  return source()
}

function source(): CopySource {
  const sheet = book.sheet()
  const rows = [0, 1, 2, 3, 4, 5]
  return {
    sheet,
    rows,
    cols: [0, 1],
    lastRow: 5,
    formulaAt: (row, column) => book.formula(row, column) ?? null,
    own: undefined,
    held: heldCells(book.runtime, book.state, book.workbook, sheet, RANGE),
  }
}

describe('a wide copy', { timeout: 60_000 }, () => {
  it('writes the text as cells show it, with line breaks quoted', async () => {
    const { plain } = clipboardText(await open(), 'id1')
    expect(plain.split('\n').slice(0, 2)).toEqual(['a<b>&c\t', '25%\t0.5'])
    expect(plain).toContain('"two\nlines"')
    expect(plain.endsWith('joined\t\nb\t')).toBe(true)
  })

  it('writes HTML with escaped text, classes for formats, formulas and merges', async () => {
    const { html } = clipboardText(await open(), 'id1')
    expect(html).toContain('<table data-copy-id="id1"')
    expect(html).toContain('a&lt;b&gt;&amp;c')
    expect(html).toMatch(/<td[^>]*x:fmla="=A2\*2"[^>]*data-ieum-origin="1,1"[^>]*>0\.5<\/td>/)
    expect(html).toContain('data-sheets-formula="=RC[-1]*2"')
    // the two bold cells share one rule
    expect(html.match(/font-weight: ?bold/g)).toHaveLength(1)
    expect(html.match(/<tr/g)).toHaveLength(6)
  })

  it('gives the same text whether cells are read or asked from the view', async () => {
    const held = await open()
    const asked = { ...held, held: null }
    expect(clipboardText(held, 'x').plain).toBe(clipboardText(asked, 'x').plain)
  })

  it('keeps for a paste what the cells hold when first asked for', async () => {
    const copy = await open()
    const cells = lateCells(() => copiedCells(copy, (formula) => formula === 'never'))
    expect(cells.taken).toBe(false)
    expect(cells.take()).toBe(true)
    expect(cells.take()).toBe(false)
    book.sheet().getCellMatrix().setValue(5, 0, { v: 'changed' })
    expect(cells.matrix.getValue(5, 0)).toMatchObject({ v: 'b', s: 'bold' })
    expect(cells.matrix.getValue(1, 1)).toMatchObject({ f: '=A2*2', v: 0.5 })
    expect(cells.matrix.getValue(4, 0)).toMatchObject({ rowSpan: 1, colSpan: 2 })
    expect(cells.matrix.getValue(4, 1)?.v ?? null).toBeNull()

    // formulas whose result has to stay go as values
    const kept = copiedCells(copy, () => true)
    expect(kept.getValue(1, 1)?.f ?? null).toBeNull()
    // and the late matrix reads by itself when Univer asks
    const late = lateCells(() => copiedCells(copy, () => false))
    expect(late.matrix.getValue(0, 0)?.v).toBe('a<b>&c')
    expect(late.taken).toBe(true)
  })

  it('ends a copy of whole columns with the content', async () => {
    await open()
    const sheet = book.sheet()
    expect(lastContentRow(sheet, span(0, 19, 0, 1), true)).toBe(5)
    expect(lastContentRow(sheet, span(0, 19, 3), true)).toBe(0)
    expect(lastContentRow(sheet, span(0, 19, 0), false)).toBe(19)
  })
})
