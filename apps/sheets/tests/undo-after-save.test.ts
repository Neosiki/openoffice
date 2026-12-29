/**
 * Undo of a wide edit once the workbook was saved with it. The grid is a new one
 * then, with other names for its styles, and the file has the change: what the
 * next save writes has to take it out of there again.
 */
import { RANGE_TYPE, type IStyleData } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'

import { fromNeutralStyle } from '../src/renderer/edit-journal'
import {
  captureUndoCarry,
  consumePendingUndoCarry,
  stashUndoCarry,
} from '../src/renderer/undo-carry'
import { unpackCells } from '../src/shared/cell-list'
import { openBook, ROWS, span, usualSheet, type Book, type SheetSpec } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const LAST = ROWS - 1
let book: Book
afterEach(() => book.dispose())

interface FileCell {
  readonly value: unknown
  readonly formula?: string | undefined
  readonly look?: object | undefined
}
type File = Map<string, FileCell>

const lookOf = (style: object | undefined): object | undefined => {
  const set = Object.entries(style ?? {}).filter(([, one]) => one !== null && one !== undefined)
  return set.length > 0 ? Object.fromEntries(set.sort(([a], [b]) => a.localeCompare(b))) : undefined
}

/** A formula stands for its result, which the save has from the app. */
const fileCell = ({ value, formula, look }: FileCell): FileCell | undefined =>
  value === null && !formula && !look
    ? undefined
    : { value: formula ? null : value, ...(formula && { formula }), ...(look && { look }) }

/** The cells of the grid, as a save of them leaves the file. */
function fileOf({ sheet, styleOf, live }: Book, sheetId: string): File {
  const file: File = new Map()
  sheet(sheetId)
    .getCellMatrix()
    .forValue((row, column, cell) => {
      const formula = cell?.f ?? live.textAt(sheetId, row, column) ?? undefined
      const look = lookOf(styleOf(row, column, sheetId))
      const one = fileCell({ value: cell?.v ?? null, formula, look })
      if (one) file.set(`${row}:${column}`, one)
    })
  return file
}

/** The first cells that differ: a diff of all of them would take minutes. */
function differences(file: File, expected: File): string[] {
  const found: string[] = []
  for (const key of new Set([...file.keys(), ...expected.keys()])) {
    const [has, wants] = [file, expected].map((cells) => JSON.stringify(cells.get(key)))
    if (has !== wants) found.push(`${key}: ${has}, not ${wants}`)
    if (found.length === 5) break
  }
  return found
}

/** The file after the edits of the journal were written over it. */
function written(file: File, book: Book, sheetId: string): File {
  let cells = new Map(file)
  const { ops, fills, styles, cells: single } = book.saved()
  const change = (row: number, column: number, now: Partial<FileCell>) => {
    const key = `${row}:${column}`
    const one = fileCell({ value: null, ...cells.get(key), ...now })
    if (one) cells.set(key, one)
    else cells.delete(key)
  }
  const each = (range: ReturnType<typeof span>, visit: (row: number, column: number) => void) => {
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      for (let column = range.startColumn; column <= range.endColumn; column += 1) {
        visit(row, column)
      }
    }
  }
  for (const op of ops.filter((one) => one.sheetId === sheetId)) {
    if (op.kind !== 'reorder-rows') throw new Error(`not expected: ${op.kind}`)
    const { area, from } = op
    const sorted = new Map(cells)
    each(area, (row, column) => {
      const source = from[row - area.startRow]!
      const cell = cells.get(`${source}:${column}`)
      const formula = cell?.formula && offsetFormulaRefs(cell.formula, row - source, 0)
      if (cell) sorted.set(`${row}:${column}`, { ...cell, ...(formula && { formula }) })
      else sorted.delete(`${row}:${column}`)
    })
    cells = sorted
  }
  for (const fill of fills.filter((one) => one.sheetId === sheetId)) {
    const { formula, startRow, startColumn } = fill
    const width = fill.endColumn - startColumn + 1
    const values = fill.values && unpackCells(fill.values, (fill.endRow - startRow + 1) * width)
    each(fill, (row, column) => {
      const [down, right] = [row - startRow, column - startColumn]
      const value = values ? values[down * width + right] : fill.value
      if (value === undefined) return
      change(row, column, { value, formula: formula && offsetFormulaRefs(formula, down, right) })
    })
  }
  type Styled = Pick<(typeof styles)[number], 'style'> & { styleReset?: boolean | undefined }
  const styled = (look: object | undefined, edit: Styled) =>
    lookOf({ ...(edit.styleReset ? {} : look), ...fromNeutralStyle(edit.style ?? {}) })
  for (const range of styles.filter((one) => one.sheetId === sheetId)) {
    each(range, (row, column) => {
      const look = styled(cells.get(`${row}:${column}`)?.look, range)
      change(row, column, { look })
    })
  }
  for (const entry of single.filter((one) => one.sheetId === sheetId)) {
    const { row, column, writeValue, value, formula } = entry
    const look = styled(cells.get(`${row}:${column}`)?.look, entry)
    change(row, column, { look, ...(writeValue || formula ? { value, formula } : {}) })
  }
  return cells
}

/** The file of the book as it is now, opened again with the undo steps of the book. */
async function saveAndReopen(formulaMode = false): Promise<File> {
  const sheets = book.workbook.getSheets().map((sheet): SheetSpec => {
    const id = sheet.getSheetId()
    const cells = structuredClone(sheet.getCellMatrix().getMatrix())
    const [rows, columns] = [sheet.getRowCount(), sheet.getColumnCount()]
    return {
      ...{ id, name: sheet.getName(), rows, columns },
      cell: (row, column) => {
        const cell = cells[row]?.[column]
        if (typeof cell?.s !== 'string') return cell ?? undefined
        return { ...cell, s: `new-${cell.s}` }
      },
      formulas: [...book.live.formulasIn(id, span(0, rows - 1, 0, columns - 1))].map((run) => ({
        ...{ column: run.startColumn, row: run.startRow, text: run.formula! },
        count: run.endRow - run.startRow + 1,
      })),
      merges: sheet
        .getMergeData()
        .map(({ startRow, endRow, startColumn, endColumn }) =>
          span(startRow, endRow, startColumn, endColumn),
        ),
    }
  })
  const styles = Object.fromEntries(
    Object.entries(book.workbook.getStyles().toJSON()).map(([id, style]) => [
      `new-${id}`,
      structuredClone(style) as IStyleData,
    ]),
  )
  const carry = captureUndoCarry(book.runtime, 'saved', false)
  expect(carry).not.toBeNull()
  book.dispose()
  book = await openBook({ sheets, styles, sha256: 'saved', formulaMode })
  stashUndoCarry(carry)
  consumePendingUndoCarry(book.runtime, 'file-saved', formulaMode)
  expect(book.journalSize()).toBe(0)
  return fileOf(book, sheets[0]!.id)
}

/** Colours and other formats in some rows, a formula of a single cell, a link. */
const striped = (): SheetSpec => {
  const sheet = usualSheet()
  return {
    ...sheet,
    columns: 12,
    cell: (row, column) => {
      const cell = sheet.cell!(row, column)
      if (row % 100 === 3 && column < 2) return { ...cell, s: 'red' }
      if (row % 100 === 5 && column === 2) return { s: 'slanted' }
      return cell
    },
    formulas: [...sheet.formulas!, { column: 3, row: 0, count: 1, text: '=A2*100' }],
  }
}
const styles = { red: { bg: { rgb: '#FF0000' } }, slanted: { it: 1 } }

/** Before, after, and before again: on the screen and in the file of the next save. */
async function undoAfterSave(edit: () => Promise<unknown>) {
  book = await openBook({ sheets: [striped()], styles })
  const before = fileOf(book, 's1')
  await edit()
  await book.settled()
  const after = fileOf(book, 's1')
  expect(differences(after, before)).toHaveLength(5)
  const file = await saveAndReopen()
  expect(differences(file, after)).toEqual([])

  await book.undo()
  expect(differences(fileOf(book, 's1'), before)).toEqual([])
  expect(differences(written(file, book, 's1'), before)).toEqual([])

  await book.redo()
  expect(differences(fileOf(book, 's1'), after)).toEqual([])
  expect(differences(written(file, book, 's1'), after)).toEqual([])
}

describe('undo after a save', { timeout: 120_000 }, () => {
  it('of a format', () =>
    undoAfterSave(() =>
      book.run('sheet.command.set-style', {
        ...book.at(),
        range: span(0, LAST, 0, 2),
        style: { type: 'bl', value: 1 },
      }),
    ))

  it('of cleared cells', () =>
    undoAfterSave(() =>
      book.run('sheet.command.clear-selection-content', {
        ...book.at(),
        ranges: [span(0, LAST, 0, 3)],
      }),
    ))

  it('of new content and formats', () =>
    undoAfterSave(async () => {
      const cells = Array.from({ length: ROWS }, (_row, row) => (row % 7 === 0 ? null : row * 10))
      book.edits.write(
        { unitId: 'file-wide', sheetId: 's1' },
        {
          areas: [span(0, LAST, 0), span(0, LAST, 2)],
          contents: [
            { ...span(0, LAST, 0), value: null, values: { cells, width: 1, row: 0, column: 0 } },
            { ...span(0, LAST, 2), value: null, formula: '=B1&"!"' },
          ],
          formats: [{ ...span(0, LAST, 0), style: { bl: 1 } }],
          rich: [],
        },
      )
    }))

  it('of a sort', () =>
    undoAfterSave(() =>
      book.run('sheet.command.sort-range', {
        ...book.at(),
        range: span(0, LAST, 0, 3),
        orderRules: [{ type: 'desc', colIndex: 0 }],
        hasTitle: false,
      }),
    ))

  it('of a fill, and the fill again, in a workbook that is small by then', async () => {
    book = await openBook({ sheets: [striped()], styles })
    const formula = '=A1+1'
    book.edits.write(
      { unitId: 'file-wide', sheetId: 's1' },
      {
        areas: [span(0, LAST, 5)],
        contents: [{ ...span(0, LAST, 5), value: null, formula }],
        formats: [],
        rich: [],
      },
    )
    await book.settled()
    await saveAndReopen(true)
    expect(book.raw(4, 5)?.f).toBe('=A5+1')
    await book.undo()
    expect(book.raw(4, 5)?.f).toBeUndefined()
    await book.redo()
    expect(book.raw(4, 5)?.f).toBe('=A5+1')
  })

  it('goes back to a sort, not past it, in a workbook that is small by then', async () => {
    book = await openBook({ sheets: [striped()], styles })
    const shown = () => [0, 1, 2].map((row) => [book.value(row, 0), book.raw(row, 2)?.f])
    await book.run('sheet.command.sort-range', {
      ...book.at(),
      range: span(0, LAST, 0, 3),
      orderRules: [{ type: 'desc', colIndex: 0 }],
      hasTitle: false,
    })
    await book.settled()
    const sorted = [ROWS, LAST, LAST - 1]
    await book.type(1, 0, { v: 7, t: 2 })
    await saveAndReopen(true)
    await book.undo()
    expect(shown()).toEqual(sorted.map((value, row) => [value, `=A${row + 1}*2`]))
    expect(await book.undo()).toBe(false)
  })

  it('of whole columns, for blank cells that got the format as their own', async () => {
    book = await openBook({ sheets: [striped()], styles })
    await book.run('sheet.command.set-style', {
      ...book.at(),
      range: { ...span(0, LAST, 0, 5), rangeType: RANGE_TYPE.COLUMN },
      style: { type: 'bg', value: { rgb: '#00FF00' } },
    })
    await book.settled()
    await saveAndReopen()
    await book.undo()
    const whole = book.saved().styles.filter((one) => one.wholeColumns)
    expect(whole.map((one) => one.startColumn)).toEqual([0, 1, 2, 3, 4, 5])
    for (const { style, startRow, endRow } of whole) {
      expect({ startRow, endRow, style }).toEqual({
        ...{ startRow: 0, endRow: LAST, style: { fillColor: null } },
      })
    }
  })

  it('of cells that were moved', () =>
    undoAfterSave(() =>
      book.run('sheet.command.move-range', {
        fromRange: span(0, LAST, 0, 1),
        toRange: span(0, LAST, 6, 7),
      }),
    ))
})
