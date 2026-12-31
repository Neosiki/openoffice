/**
 * A sort of a small table (Univer's own reorder-range, as the ribbon and the
 * filter menu run it) carries the link of each cell to the row the cell lands
 * on, and undo puts the links back.
 */
import type { IRange } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { toSaveHyperlinkEdits } from '../src/renderer/edit-journal'
import { sortLinks } from '../src/renderer/moved-links'
import { fileHyperlinkAt } from '../src/renderer/univer-sync'
import { openBook, span, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

/** A title in row 3, and under it a number, a letter and a name with its link. */
const ROWS = [
  [2, 'b', 'two'],
  [1, 'b', 'one'],
  [2, 'a', 'two again'],
  [3, 'a', 'none'],
] as const
const FIRST = 3

async function openTable() {
  book = await openBook({
    formulaMode: true,
    sheets: [
      {
        ...{ id: 's1', name: 'Data', rows: 12, columns: 5 },
        cell: (row, column) => {
          if (row === FIRST - 1 && column < 3) return { v: `title ${column}`, t: 1 }
          const v = ROWS[row - FIRST]?.[column]
          return v === undefined ? undefined : { v, t: typeof v === 'number' ? 2 : 1 }
        },
      },
    ],
  })
  const { state, commands } = book
  const targets = ROWS.flatMap(([, , name], at) =>
    name === 'none' ? [] : [[`${FIRST + at}:2`, `https://example.com/${name}`] as const],
  )
  state.hyperlinkTargets.set('s1', new Map(targets))
  // What App.tsx does with the mutation of Univer's own sort.
  commands.onCommandExecuted((command) => {
    if (command.id !== 'sheet.mutation.reorder-range') return
    const { range, order } = command.params as { range: IRange; order: Record<number, number> }
    const from = Array.from(
      { length: range.endRow - range.startRow + 1 },
      (_row, at) => order[range.startRow + at] ?? range.startRow + at,
    )
    sortLinks(state, 's1', range, from)
  })
  return {
    sort: (...rules: readonly (readonly ['asc' | 'desc', number])[]) =>
      book.run('sheet.command.sort-range', {
        ...book.at(),
        range: span(FIRST - 1, FIRST + ROWS.length - 1, 0, 2),
        orderRules: rules.map(([type, colIndex]) => ({ type, colIndex })),
        hasTitle: true,
      }),
    names: () => ROWS.map((_row, at) => book.value(FIRST + at, 2)),
    /** Every name has its own link, the one without has none, and so has the title. */
    linked: () => {
      for (let row = 0; row < 12; row += 1) {
        const name = row < FIRST ? undefined : book.value(row, 2)
        const own = name && name !== 'none' ? `https://example.com/${name}` : undefined
        expect([row, fileHyperlinkAt(state, 's1', row, 2)]).toEqual([row, own])
      }
      expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    },
  }
}

describe('links of a sorted table', () => {
  it('go along in a table with a title that begins further down, by several columns', async () => {
    const table = await openTable()
    await table.sort(['desc', 0], ['asc', 1])
    expect(table.names()).toEqual(['none', 'two again', 'two', 'one'])
    table.linked()
    expect(book.saved().ops).toEqual([
      {
        ...{ sheetId: 's1', kind: 'reorder-rows' },
        area: span(FIRST - 1, FIRST + 3, 0, 2),
        from: [2, 6, 5, 3, 4],
      },
    ])
  })

  it('stay with the cells of a hidden row, which the sort leaves in place', async () => {
    const table = await openTable()
    await book.run('sheet.command.set-rows-hidden', {
      ...book.at(),
      ranges: [span(FIRST + 1, FIRST + 1, 0, 4)],
    })
    await table.sort(['desc', 0], ['asc', 1])
    expect(table.names()).toEqual(['none', 'one', 'two again', 'two'])
    table.linked()
  })

  it('go back step by step, and forth again', async () => {
    const table = await openTable()
    await table.sort(['asc', 0], ['asc', 1])
    await table.sort(['desc', 0], ['desc', 1])
    expect(table.names()).toEqual(['none', 'two', 'two again', 'one'])
    table.linked()
    await book.undo()
    expect(table.names()).toEqual(['one', 'two again', 'two', 'none'])
    table.linked()
    await book.undo()
    expect(table.names()).toEqual(['two', 'one', 'two again', 'none'])
    table.linked()
    expect(book.saved().ops).toEqual([])
    await book.redo()
    expect(table.names()).toEqual(['one', 'two again', 'two', 'none'])
    table.linked()
  })
})
