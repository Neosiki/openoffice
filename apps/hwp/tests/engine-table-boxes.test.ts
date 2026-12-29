/**
 * How tall the rows of a table draw (studio-plugin/table-read.mjs, table-structure.mjs rowHeights)
 * beside a table inside a cell that has the same numbers, since it counts the paragraphs of its
 * cell. The engine took the first of the two on a page, before its patch 0120.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { drawnHeights } from '../studio-plugin/table-read.mjs'
import { rowHeights } from '../studio-plugin/table-structure.mjs'
import { bridgeOf, tableEditor } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const blank = () =>
  new HwpDocument(readFileSync(join(import.meta.dirname, '../src/renderer/assets/blank.hwp')))

const ROWS = [3000, 5250, 4500]

/** Puts a 3×2 table with the rows of ROWS into paragraph `para`. */
function putTable(doc: HwpDocument, para: number) {
  const wasm = bridgeOf(doc)
  const { paraIdx: ppi, controlIdx: ci } = wasm.createTable(0, para, 0, 3, 2)
  const changes = [0, 1, 2, 3, 4, 5].map((cellIdx) => ({
    cellIdx,
    heightDelta: ROWS[Math.floor(cellIdx / 2)] - wasm.getCellProperties(0, ppi, ci, cellIdx).height,
  }))
  wasm.resizeTableCells(0, ppi, ci, changes)
  return { ppi, ci }
}

/** A one-row table with a 2×2 one in the second paragraph of its first cell. */
function putNest(doc: HwpDocument, para: number) {
  const wasm = bridgeOf(doc)
  const { paraIdx: ppi, controlIdx: ci } = wasm.createTable(0, para, 0, 1, 2)
  wasm.splitParagraphInCell(0, ppi, ci, 0, 0, 0)
  const inside = [{ controlIndex: ci, cellIndex: 0, cellParaIndex: 1 }]
  wasm.createTableInCellByPath(0, ppi, inside, 0, { rowCount: 2, colCount: 2 })
  return { ppi, ci }
}

const expectRows = (heights: number[] | null) => {
  expect(heights).toHaveLength(3)
  heights!.forEach((height, row) => expect(Math.abs(height - ROWS[row])).toBeLessThan(60))
}

describe('the rows of a table beside one with the same numbers', () => {
  it('are its own where the other is drawn before it on the page', () => {
    const doc = blank()
    putNest(doc, 0)
    const at = putTable(doc, 1)
    expect(at).toEqual({ ppi: 1, ci: 0 })
    expect(bridgeOf(doc).getTableCellBboxes(0, 1, 0)).toHaveLength(6)
    expectRows(rowHeights(bridgeOf(doc), { sec: 0, ...at }))
    expect(drawnHeights(bridgeOf(doc), { sec: 0, ...at }).size).toBe(6)

    const editor = tableEditor(doc, at)
    editor.go(1, 0)
    editor.press('f5', 'ctrl+down')
    const [first, second, third] = editor.rows()
    expect(Math.abs(first - ROWS[0])).toBeLessThan(60)
    expect(second - ROWS[1]).toBeGreaterThan(200)
    expect(Math.abs(third - ROWS[2])).toBeLessThan(60)
  })

  it('are its own where the other has as many cells', () => {
    const doc = blank()
    const wasm = bridgeOf(doc)
    const outer = wasm.createTable(0, 0, 0, 1, 2)
    wasm.splitParagraphInCell(0, outer.paraIdx, outer.controlIdx, 0, 0, 0)
    const inside = [{ controlIndex: outer.controlIdx, cellIndex: 0, cellParaIndex: 1 }]
    wasm.createTableInCellByPath(0, outer.paraIdx, inside, 0, { rowCount: 3, colCount: 2 })
    const at = putTable(doc, 1)
    expect(wasm.getTableCellBboxes(0, at.ppi, at.ci)).toHaveLength(6)
    expectRows(rowHeights(wasm, { sec: 0, ...at }))
  })

  it('are its own where the other is on the next page', () => {
    const doc = blank()
    const wasm = bridgeOf(doc)
    wasm.insertText(0, 0, 0, '글')
    wasm.splitParagraph(0, 0, 1)
    const at = putTable(doc, 1)
    // empty lines to the next page
    for (let i = 0; i < 50; i += 1) wasm.splitParagraph(0, 2, 0)
    putNest(doc, wasm.getParagraphCount(0) - 1)
    const pages = wasm
      .getTableCellBboxes(0, at.ppi, at.ci)
      .map((box: { pageIndex: number }) => box.pageIndex)
    expect(new Set(pages)).toEqual(new Set([0]))
    expectRows(rowHeights(wasm, { sec: 0, ...at }))
    expectRows(rowHeights(wasm, { sec: 0, ...at, page: 0 }))
  })
})

describe('the rows of a long table', () => {
  it('are told the same from any page it is on', () => {
    const doc = blank()
    const wasm = bridgeOf(doc)
    const { paraIdx: ppi, controlIdx: ci } = wasm.createTable(0, 0, 0, 60, 2)
    wasm.setTableProperties(0, ppi, ci, { treatAsChar: false, pageBreak: 2 })
    const cells = Array.from({ length: 120 }, (_, cellIdx) => cellIdx)
    wasm.resizeTableCells(
      0,
      ppi,
      ci,
      cells.map((cellIdx) => ({ cellIdx, heightDelta: 1700 })),
    )
    const at = { sec: 0, ppi, ci }
    const whole = rowHeights(wasm, at)!
    expect(whole).toHaveLength(60)
    const last = Math.max(
      ...wasm.getTableCellBboxes(0, ppi, ci).map((box: { pageIndex: number }) => box.pageIndex),
    )
    expect(last).toBeGreaterThan(0)
    for (let page = 0; page <= last; page += 1) {
      expect(rowHeights(wasm, { ...at, page })).toEqual(whole)
    }
  })
})
