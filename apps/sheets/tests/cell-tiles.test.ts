/**
 * Cells copied over a great many others as one change: they repeat over the
 * target, formulas move along, and merges and rules go with them.
 */
import {
  AddConditionalRuleMutation,
  ConditionalFormattingRuleModel,
} from '@univerjs/sheets-conditional-formatting'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  contentsOf,
  createCellTiler,
  crosses,
  linesOf,
  rowSpans,
  takesContent,
  tiledRanges,
  type TileSource,
} from '../src/renderer/cell-tiles'
import { openBook, span, UNIT, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book | undefined
afterEach(() => book?.dispose())

describe('ranges', () => {
  it('are told apart and laid out', () => {
    expect(rowSpans([1, 2, 3, 7, 9, 10])).toEqual([
      [1, 3],
      [7, 7],
      [9, 10],
    ])
    expect(crosses(span(0, 2, 0), span(2, 5, 0))).toBe(true)
    expect(crosses(span(0, 2, 0), span(3, 5, 0))).toBe(false)
    expect(linesOf(span(2, 3, 1, 2))).toEqual({ rows: [2, 3], cols: [1, 2] })
    // the second of two copied rows, repeated three times
    expect(tiledRanges(linesOf(span(0, 1, 0)), linesOf(span(10, 15, 3)), [span(1, 1, 0)])).toEqual(
      [span(11, 11, 3), span(13, 13, 3), span(15, 15, 3)].map((range) =>
        expect.objectContaining(range),
      ),
    )
    expect(tiledRanges(linesOf(span(0, 1, 0)), linesOf(span(10, 15, 3)), [span(5, 6, 0)])).toEqual(
      [],
    )
  })
})

describe('contentsOf', () => {
  const source = {
    rows: [0, 1],
    cols: [0],
    cell: (down: number) =>
      [
        { v: 'a', t: 1 },
        { v: 2, t: 2 },
      ][down],
    formula: (down: number) => (down === 1 ? '=A1+1' : null),
  } as unknown as TileSource

  it('repeats values, moves formulas along, or takes the results without them', () => {
    const target = linesOf(span(10, 13, 2))
    expect(contentsOf({ source, target, formulas: true }).contents).toEqual([
      expect.objectContaining({ ...span(11, 11, 2), formula: '=C11+1' }),
      expect.objectContaining({ ...span(13, 13, 2), formula: '=C13+1' }),
      expect.objectContaining({
        ...span(10, 13, 2),
        values: expect.objectContaining({ cells: ['a', undefined, 'a', undefined] }),
      }),
    ])
    expect(contentsOf({ source, target, formulas: false }).contents).toEqual([
      expect.objectContaining({
        values: expect.objectContaining({ cells: ['a', 2, 'a', 2] }),
      }),
    ])
  })

  it('writes one copied row over many as one content for each column', () => {
    const row = {
      rows: [0],
      cols: [0, 1],
      cell: (_down: number, right: number) => ({ v: right, t: 2 }),
      formula: (_down: number, right: number) => (right === 1 ? '=A1*2' : null),
    } as unknown as TileSource
    const target = linesOf(span(1, 30_000, 0, 1))
    expect(contentsOf({ source: row, target, formulas: true }).contents).toEqual([
      { ...span(1, 30_000, 0), value: 0 },
      { ...span(1, 30_000, 1), value: null, formula: '=A2*2' },
    ])
  })
})

describe('tile', { timeout: 60_000 }, () => {
  const ROWS = 24_000

  async function open() {
    book = await openBook({
      styles: { b: { bl: 1 } },
      sheets: [
        {
          id: 's1',
          name: 'S',
          rows: ROWS,
          columns: 8,
          cell: (row, column) =>
            row === 0 && column === 0
              ? { v: 7, t: 2, s: 'b' }
              : row === 1 && column === 0
                ? { v: 'two', t: 1 }
                : column === 3
                  ? { v: 'old', t: 1 }
                  : undefined,
          formulas: [{ column: 1, row: 0, count: 2, text: '=A1' }],
        },
      ],
    })
    return createCellTiler({
      runtime: book.runtime,
      lazyWorkbookRef: book.lazyWorkbookRef,
      edits: book.edits,
    })
  }

  it('repeats cells with formats, formulas and rules, as one step', async () => {
    const tiler = await open()
    const at = { unitId: UNIT, subUnitId: 's1' }
    await book!.run(AddConditionalRuleMutation.id, {
      ...at,
      rule: {
        cfId: 'rule',
        ranges: [span(0, 1, 0)],
        stopIfTrue: false,
        rule: {
          type: 'highlightCell',
          subType: 'number',
          operator: 'greaterThan',
          value: 1,
          style: {},
        },
      },
    })
    await book!.run('data-validation.mutation.addRule', {
      ...at,
      rule: { uid: 'dv', type: 'whole', ranges: [span(0, 1, 0)], formula1: '1' },
    })
    const before = book!.picture()
    const source = tiler.cellsOf(at, linesOf(span(0, 1, 0, 1)))!
    const target = linesOf(span(0, ROWS - 1, 2, 3))
    const done = tiler.tile({
      ...{ source, place: at, target },
      content: true,
      formulas: true,
      look: true,
      validation: true,
    })
    expect(done).toBe(true)
    await book!.settled()
    expect(book!.value(ROWS - 2, 2)).toBe(7)
    expect(book!.value(ROWS - 1, 2)).toBe('two')
    expect(book!.styleOf(ROWS - 2, 2)).toMatchObject({ bl: 1 })
    expect(book!.styleOf(ROWS - 1, 2)?.bl).toBeFalsy()
    expect(book!.formula(ROWS - 1, 3)).toBe(`=C${ROWS}`)
    expect(book!.value(ROWS - 1, 3)).toBe('two')
    const injector = book!.univer.__getInjector()
    const ruled = () =>
      injector.get(ConditionalFormattingRuleModel).getSubunitRules(UNIT, 's1')![0]!.ranges
    const validated = () =>
      injector
        .get(SheetDataValidationModel)
        .getRules(UNIT, 's1')[0]!
        .ranges.some((range) => range.startColumn <= 2 && range.endRow === ROWS - 1)
    expect(ruled().some((range) => range.startColumn <= 2 && range.endColumn >= 2)).toBe(true)
    expect(validated()).toBe(true)

    const after = book!.picture()
    await book!.undo()
    expect(book!.picture()).toEqual(before)
    expect(book!.journalSize()).toBe(0)
    expect(ruled()).toEqual([expect.objectContaining(span(0, 1, 0))])
    expect(validated()).toBe(false)
    await book!.redo()
    expect(book!.picture()).toEqual(after)
  })

  it('gives every other row the rule and the format of the row it repeats', async () => {
    const tiler = await open()
    const at = { unitId: UNIT, subUnitId: 's1' }
    await book!.run('data-validation.mutation.addRule', {
      ...at,
      rule: { uid: 'dv', type: 'whole', ranges: [span(0, 0, 0)], formula1: '1' },
    })
    const rules = () =>
      book!.univer
        .__getInjector()
        .get(SheetDataValidationModel)
        .getRules(UNIT, 's1')
        .map(({ uid, ranges }) => [uid, ranges])
    const own = [['dv', [expect.objectContaining(span(0, 0, 0))]]]
    const source = tiler.cellsOf(at, linesOf(span(0, 1, 0)))!
    const done = tiler.tile({
      ...{ source, place: at, target: linesOf(span(0, ROWS - 1, 2)) },
      content: true,
      formulas: true,
      look: true,
      validation: true,
    })
    expect(done).toBe(true)
    const even = Array.from({ length: ROWS / 2 }, (_row, pair) => span(pair * 2, pair * 2, 2))
    const everywhere = [['dv', [span(0, 0, 0), ...even].map((one) => expect.objectContaining(one))]]
    // Sorted by row: the copied cell stands before the first of the new ones.
    expect(rules()).toEqual(everywhere)
    expect(book!.saved().styles.filter(({ style }) => style?.bold)).toHaveLength(ROWS / 2)
    await book!.undo()
    expect(rules()).toEqual(own)
    expect(book!.journalSize()).toBe(0)
    await book!.redo()
    expect(rules()).toEqual(everywhere)
  })

  it('copies merged cells as often as the source repeats', async () => {
    const tiler = await open()
    const at = { unitId: UNIT, subUnitId: 's1' }
    await book!.run('sheet.mutation.add-worksheet-merge', { ...at, ranges: [span(0, 0, 0, 1)] })
    const merges = () =>
      book!
        .sheet()
        .getMergeData()
        .map(({ startRow, startColumn, endColumn }) => [startRow, startColumn, endColumn])
        .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)
    const source = tiler.cellsOf(at, linesOf(span(0, 1, 0, 1)))!
    const done = tiler.tile({
      ...{ source, place: at, target: linesOf(span(10, 15, 4, 5)) },
      content: true,
      formulas: true,
      look: true,
      validation: true,
    })
    expect(done).toBe(true)
    await book!.settled()
    expect(merges()).toEqual([
      [0, 0, 1],
      [10, 4, 5],
      [12, 4, 5],
      [14, 4, 5],
    ])
    await book!.undo()
    expect(merges()).toEqual([[0, 0, 1]])
    await book!.redo()
    expect(merges()).toHaveLength(4)
  })

  it('leaves alone what it cannot do: a merge that sticks out, a protected sheet', async () => {
    const tiler = await open()
    const at = { unitId: UNIT, subUnitId: 's1' }
    const source = tiler.cellsOf(at, linesOf(span(0, 0, 0)))!
    await book!.run('sheet.mutation.add-worksheet-merge', { ...at, ranges: [span(0, 1, 5, 6)] })
    const done = tiler.tile({
      ...{ source, place: at, target: linesOf(span(0, 100, 5)) },
      content: true,
      formulas: true,
      look: true,
      validation: true,
    })
    expect(done).toBeUndefined()
    expect(takesContent(book!.runtime, book!.state, UNIT, 's1')).toBe(true)
    book!.state.sheetProtections.set('s1', { protected: true } as never)
    expect(takesContent(book!.runtime, book!.state, UNIT, 's1')).toBe(false)
    expect(takesContent(book!.runtime, book!.state, 'file-other', 's1')).toBe(false)
  })
})
