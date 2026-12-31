/**
 * A sort of a small table (Univer's own reorder-range, as the filter menu runs
 * it) carries the link of each cell to the row the cell lands on, and undo
 * puts the links back — none is left on the row it came from.
 */
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  RedoCommand,
  UndoCommand,
  Univer,
  UniverInstanceType,
  type IRange,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createEditJournal,
  hyperlinkEditAt,
  toSaveHyperlinkEdits,
} from '../src/renderer/edit-journal'
import { sortLinks } from '../src/renderer/moved-links'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const GOOGLE = 'https://google.com/'
const IEUM = 'https://ieumoffice.com/'

let univer: Univer | null = null
afterEach(() => {
  univer?.dispose()
  univer = null
})

function openTable() {
  univer = new Univer({ locale: LocaleType.EN_US, logLevel: LogLevel.ERROR })
  univer.registerPlugin(UniverSheetsPlugin)
  const numbers = [3, 1, 2, 4]
  const texts = ['google.com', 'example.net', 'ieumoffice.com', 'naver.com']
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: 'wb',
    sheetOrder: ['s1'],
    sheets: {
      s1: {
        id: 's1',
        name: 'Data',
        rowCount: 10,
        columnCount: 4,
        cellData: Object.fromEntries(
          numbers.map((number, row) => [row, { 0: { v: number }, 1: { v: texts[row] } }]),
        ),
      },
    },
  })
  const api = FUniver.newAPI(univer)
  const injector = (
    univer as unknown as { __getInjector(): { get<T>(token: unknown): T } }
  ).__getInjector()
  const commands = injector.get<ICommandService>(ICommandService)
  injector.get(IUndoRedoService)
  injector.get<IUniverInstanceService>(IUniverInstanceService).focusUnit('wb')
  // The file puts google.com on B2 and ieumoffice.com on B4.
  const state = {
    editJournal: createEditJournal(),
    hyperlinkTargets: new Map([
      [
        's1',
        new Map([
          ['0:1', GOOGLE],
          ['2:1', IEUM],
        ]),
      ],
    ]),
    hyperlinkAreas: new Map(),
  } as unknown as Pick<LazyWorkbookState, 'hyperlinkTargets' | 'hyperlinkAreas' | 'editJournal'>
  const area = { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }
  // What App.tsx does with the mutation Univer's own sort runs.
  commands.onCommandExecuted((command) => {
    const params = command.params as
      { subUnitId?: string; range?: IRange; order?: Record<number, number> } | undefined
    if (command.id !== 'sheet.mutation.reorder-range' || !params?.range || !params.subUnitId) return
    const { startRow, endRow } = params.range
    const from = Array.from(
      { length: endRow - startRow + 1 },
      (_row, at) => params.order?.[startRow + at] ?? startRow + at,
    )
    sortLinks(
      state,
      params.subUnitId,
      params.range,
      new Map(from.map((source, at): [number, number] => [source, startRow + at])),
    )
  })
  const sheet = api.getActiveWorkbook()!.getActiveSheet()
  const rows = [0, 1, 2, 3]
  return {
    /** `order`: for each row, the row its cells come from. */
    sort: (order: Record<number, number>) =>
      commands.executeCommand('sheet.command.reorder-range', {
        unitId: 'wb',
        subUnitId: 's1',
        range: area,
        order,
      }),
    undo: () => commands.executeCommand(UndoCommand.id),
    redo: () => commands.executeCommand(RedoCommand.id),
    numbers: () => rows.map((row) => sheet.getRange(row, 0).getValue()),
    texts: () => rows.map((row) => sheet.getRange(row, 1).getValue()),
    linkAt: (row: number): string | null => {
      const edited = hyperlinkEditAt(state.editJournal, 's1', row, 1)
      if (edited !== undefined) return edited
      return state.hyperlinkTargets.get('s1')?.get(`${row}:1`) ?? null
    },
    saved: () => toSaveHyperlinkEdits(state.editJournal),
  }
}

describe('links of a sorted table', () => {
  it('ascending: a link goes to the row its cell lands on, and is saved there', async () => {
    const table = openTable()
    // A: 3, 1, 2, 4 → ascending: rows 1, 2, 0, 3
    await table.sort({ 0: 1, 1: 2, 2: 0, 3: 3 })
    expect(table.numbers()).toEqual([1, 2, 3, 4])
    expect(table.texts()).toEqual(['example.net', 'ieumoffice.com', 'google.com', 'naver.com'])
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, IEUM, GOOGLE, null])
    expect(table.saved()).toEqual(
      expect.arrayContaining([
        { sheetId: 's1', row: 0, column: 1, target: null },
        { sheetId: 's1', row: 1, column: 1, target: IEUM },
        { sheetId: 's1', row: 2, column: 1, target: GOOGLE },
      ]),
    )
    expect(table.saved()).toHaveLength(3)
  })

  it('descending: the link at a row opens what that row now shows', async () => {
    const table = openTable()
    // A: 3, 1, 2, 4 → descending: rows 3, 0, 2, 1
    await table.sort({ 0: 3, 1: 0, 2: 2, 3: 1 })
    expect(table.numbers()).toEqual([4, 3, 2, 1])
    expect(table.texts()).toEqual(['naver.com', 'google.com', 'ieumoffice.com', 'example.net'])
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, GOOGLE, IEUM, null])
    expect(table.saved()).toEqual(
      expect.arrayContaining([
        { sheetId: 's1', row: 0, column: 1, target: null },
        { sheetId: 's1', row: 1, column: 1, target: GOOGLE },
      ]),
    )
    expect(table.saved()).toHaveLength(2)
  })

  it('undo puts the links back where they were, leaving nothing to save; redo moves them again', async () => {
    const table = openTable()
    await table.sort({ 0: 1, 1: 2, 2: 0, 3: 3 })
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, IEUM, GOOGLE, null])
    await table.undo()
    expect(table.numbers()).toEqual([3, 1, 2, 4])
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([GOOGLE, null, IEUM, null])
    expect(table.saved()).toEqual([])
    await table.redo()
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, IEUM, GOOGLE, null])
    expect(table.saved()).toHaveLength(3)
  })

  it('a second sort builds on the first, and each undo takes back its own step', async () => {
    const table = openTable()
    await table.sort({ 0: 1, 1: 2, 2: 0, 3: 3 })
    await table.sort({ 0: 3, 1: 0, 2: 2, 3: 1 })
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, null, GOOGLE, IEUM])
    await table.undo()
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([null, IEUM, GOOGLE, null])
    await table.undo()
    expect([0, 1, 2, 3].map(table.linkAt)).toEqual([GOOGLE, null, IEUM, null])
    expect(table.saved()).toEqual([])
  })
})
