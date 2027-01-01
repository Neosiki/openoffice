/**
 * Find and Replace in a workbook whose formulas the app keeps (live-formulas.ts).
 *
 * Univer composes what each cell shows, a few microseconds a cell, draws a mark
 * for every match and writes the replacements one by one: over four million
 * cells the window stands still for ten seconds and more. Here the texts are
 * read from the cells, marks are drawn for the matches on screen, and all
 * replacements are one change (wide-edits.ts). Formulas are found by their text
 * and are not written over by what they show.
 */
import {
  CommandType,
  getNumfmtParseValueFilter,
  ICommandService,
  IUndoRedoService,
  ObjectMatrix,
  Tools,
  CellValueType,
  type ICellData,
  type IRange,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  FindBy,
  FindDirection,
  type IFindMatch,
  type IFindQuery,
  type IReplaceAllResult,
} from '@univerjs/find-replace'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'

import type { Rows } from './cell-restyle'
import type { RangeContent } from './edit-journal'
import type { CellSpan } from './formula-runs'
import { effectiveSheetProtection } from './sheet-protection'
import { shownTextReader } from './shown-text'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import type { WideEdits, WriteChange } from './wide-edits'

export interface WideFindContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly editsRef: { readonly current: WideEdits | null }
}

interface CellMatch extends IFindMatch {
  readonly isFormula: boolean
  readonly range: { readonly subUnitId: string; readonly range: IRange }
}

/// Univer keeps its model to itself.
export interface FindModelInternals {
  _workbook: Workbook
  _query: Nullable<IFindQuery>
  _matches: CellMatch[]
  readonly currentMatch: Nullable<CellMatch>
  start(query: IFindQuery): void
  disposeWithMe(disposable: { dispose(): void }): unknown
  replaceAll(replaceString: string): Promise<IReplaceAllResult>
  _findInRange(
    worksheet: Worksheet,
    query: IFindQuery,
    range: IRange,
    unitId: string,
    isKnown?: (row: number, column: number) => boolean,
  ): { results: CellMatch[] }
  _updateFindHighlight(): void
  _updateCurrentHighlightShape(index?: number): void
  _getReplacedCellData(
    match: CellMatch,
    worksheet: Worksheet,
    formulas: boolean,
    findString: string,
    replaceString: string,
    flags: string,
  ): ICellData | null
}

type Value = RangeContent['value'] | undefined

/// From this number on the replacements on a sheet are one change.
const MANY_REPLACEMENTS = 1_000
/// Marks are drawn for this many rows and columns around those on screen.
const MARGIN = 40
/// Mutations that leave what cells hold as it is.
const KEEPS_CONTENT =
  /row-auto-height|worksheet-row-height|worksheet-col-width|set-frozen|gridlines|selections|scroll|zoom/

/// Where they are drawn before the sheet has been.
const FIRST_SCREEN = { startRow: 0, endRow: 200, startColumn: 0, endColumn: 60 }

const patched = new WeakSet<object>()

/** Whether a text is what the query asks for; the query is trimmed, and in lower case unless case counts. */
export function textTest(query: IFindQuery): (text: string) => boolean {
  const { findString = '', caseSensitive, matchesTheWholeCell } = query
  const known = new Map<string, boolean>()
  const test = (text: string): boolean => {
    const own = caseSensitive ? text : text.toLowerCase()
    return matchesTheWholeCell
      ? own.replace(/^ +| +$/g, '') === findString
      : own.includes(findString)
  }
  return (text) => {
    let hit = known.get(text)
    if (hit === undefined) {
      hit = test(text)
      if (known.size < 200_000) known.set(text, hit)
    }
    return hit
  }
}

/** What typing the text would put into the cell. */
function typedValue(text: string, asText: boolean): Value {
  if (asText || text === '') return text === '' ? null : text
  // Spreadsheet entry treats JavaScript radix prefixes as text, as does lazy-find.
  const trimmed = text.trim()
  if (/^0[xbo]/i.test(trimmed)) return text
  if (trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed)
  const parsed = getNumfmtParseValueFilter(text)?.v
  return typeof parsed === 'number' ? parsed : text
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The value of a cell with the text in it replaced; undefined: it does not have it. */
export function replacedValue(
  cell: ICellData,
  shown: string | null,
  find: RegExp,
  replacement: string,
  asText: boolean,
): Value {
  const raw = String(cell.v ?? '')
  const next = raw.replace(find, () => replacement)
  if (next !== raw) return typedValue(next, asText)
  // A date is found by how it looks, and what is typed for it looks that way.
  const seen = shown?.replace(find, () => replacement)
  return seen === undefined || seen === shown ? undefined : typedValue(seen, asText)
}

export function patchWideFind(proto: FindModelInternals, ctx: WideFindContext): void {
  if (patched.has(proto)) return
  patched.add(proto)
  const { runtime, lazyWorkbookRef, editsRef } = ctx
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const stateOf = (unitId: string): LazyWorkbookState | null => {
    const state = lazyWorkbookRef.current
    return state?.live?.ready && unitId === `file-${state.file.sha256}` ? state : null
  }

  // --------------------------------------------------------------- the search

  /// A model searches again after every mutation, most of which change no cell.
  let version = 0
  commands.onCommandExecuted(({ id, type }) => {
    if (type === CommandType.MUTATION && !KEEPS_CONTENT.test(id)) version += 1
  })
  let last: { key: string; version: number; query: IFindQuery; results: CellMatch[] } | null = null
  /// Replacing asks cell by cell what each shows.
  let reader: { of: Worksheet; version: number; read: ReturnType<typeof shownTextReader> } | null =
    null
  const shownIn = (worksheet: Worksheet, workbook: Workbook, state: LazyWorkbookState) => {
    if (reader?.of !== worksheet || reader.version !== version) {
      const read = shownTextReader(runtime, worksheet, workbook, state.file)
      reader = { of: worksheet, version, read }
    }
    return reader.read
  }

  const findInRange = proto._findInRange
  proto._findInRange = function (worksheet, query, range, unitId, isKnown) {
    const state = stateOf(unitId)
    if (!state) return findInRange.call(this, worksheet, query, range, unitId, isKnown)
    const subUnitId = worksheet.getSheetId()
    const { startRow, startColumn } = range
    const key = isKnown
      ? ''
      : [subUnitId, startRow, range.endRow, startColumn, range.endColumn].join()
    if (key && last?.key === key && last.version === version && last.query === query) {
      return { results: last.results }
    }
    const rows = worksheet.getCellMatrix().getMatrix() as Rows
    const runs = state.live!.runs.get(subUnitId)
    const byFormula = query.findBy === FindBy.FORMULA
    const textOf = shownTextReader(runtime, worksheet, this._workbook, state.file)
    const test = textTest(query)
    const merges = worksheet.getMergeData()
    const results: CellMatch[] = []
    const look = (row: number, column: number, cell: Nullable<ICellData>): void => {
      if (!cell) return
      let text = textOf(cell, column)
      let isFormula: boolean | undefined
      if (byFormula) {
        const formula = cell.f ?? runs?.textAt(row, column)
        isFormula = Boolean(formula || cell.si)
        if (formula) text = formula
      }
      if (!text || !test(text) || worksheet.getRowFiltered(row) || isKnown?.(row, column)) return
      isFormula ??= Boolean(cell.f || cell.si || runs?.runAt(row, column))
      const merge =
        merges.length > 0
          ? merges.find((one) => one.startRow === row && one.startColumn === column)
          : undefined
      results.push({
        provider: 'sheets-find-replace-provider',
        unitId,
        replaceable: byFormula || !isFormula,
        isFormula,
        range: {
          subUnitId,
          range: {
            startRow: row,
            startColumn: column,
            endRow: merge?.endRow ?? row,
            endColumn: merge?.endColumn ?? column,
          },
        },
      })
    }
    const endRow = Math.min(range.endRow, worksheet.getCellMatrix().getLength() - 1)
    const endColumn = Math.min(range.endColumn, worksheet.getColumnCount() - 1)
    if (query.findDirection === FindDirection.COLUMN) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        for (let row = startRow; row <= endRow; row += 1) look(row, column, rows[row]?.[column])
      }
    } else {
      for (let row = startRow; row <= endRow; row += 1) {
        const cells = rows[row]
        for (const at in cells) {
          const column = Number(at)
          if (column >= startColumn && column <= endColumn) look(row, column, cells[column])
        }
      }
    }
    if (key) last = { key, version, query, results }
    return { results }
  }

  // ---------------------------------------------------------------- the marks

  const drawn = new WeakMap<FindModelInternals, CellMatch[]>()
  const mark = proto._updateFindHighlight
  proto._updateFindHighlight = function () {
    if (!stateOf(this._workbook.getUnitId())) {
      mark.call(this)
      return
    }
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const view = sheet?.getVisibleRange() ?? FIRST_SCREEN
    const sheetId = sheet?.getSheetId()
    const all = this._matches
    const near = all.filter(({ range: { subUnitId, range } }) => {
      if (subUnitId !== sheetId) return false
      return (
        range.endRow >= view.startRow - MARGIN &&
        range.startRow <= view.endRow + MARGIN &&
        range.endColumn >= view.startColumn - MARGIN &&
        range.startColumn <= view.endColumn + MARGIN
      )
    })
    this._matches = near
    try {
      mark.call(this)
    } finally {
      this._matches = all
    }
    drawn.set(this, near)
  }
  const markCurrent = proto._updateCurrentHighlightShape
  proto._updateCurrentHighlightShape = function (index) {
    if (index === undefined || !stateOf(this._workbook.getUnitId())) {
      markCurrent.call(this, index)
      return
    }
    const at = this.currentMatch ? (drawn.get(this)?.indexOf(this.currentMatch) ?? -1) : -1
    markCurrent.call(this, at < 0 ? undefined : at)
  }
  const start = proto.start
  proto.start = function (query) {
    let timer: ReturnType<typeof setTimeout> | null = null
    const scrolled = runtime.univerAPI.addEvent(runtime.univerAPI.Event.Scroll, () => {
      if (timer !== null || !stateOf(this._workbook.getUnitId())) return
      timer = setTimeout(() => {
        timer = null
        this._updateFindHighlight()
        this._updateCurrentHighlightShape(0)
      }, 60)
    })
    this.disposeWithMe({
      dispose: () => {
        if (timer !== null) clearTimeout(timer)
        scrolled.dispose()
        last = null
        reader = null
      },
    })
    start.call(this, query)
  }

  // --------------------------------------------------------- the replacements

  const replaced = proto._getReplacedCellData
  proto._getReplacedCellData = function (match, worksheet, formulas, find, replacement, flags) {
    const state = stateOf(match.unitId)
    const cell = worksheet.getCellRaw(match.range.range.startRow, match.range.range.startColumn)
    if (!state || cell?.p) {
      return replaced.call(this, match, worksheet, formulas, find, replacement, flags)
    }
    const { startRow: row, startColumn: column } = match.range.range
    const pattern = new RegExp(escaped(find), flags)
    if (match.isFormula) {
      const text = formulas && (cell?.f ?? state.live!.textAt(worksheet.getSheetId(), row, column))
      return text ? { f: text.replace(pattern, () => replacement), v: null } : null
    }
    if (!cell) return null
    const shown = shownIn(worksheet, this._workbook, state)(cell, column)
    const style = worksheet.getComposedCellStyleByCellData(row, column, cell)
    const asText = cell.t === CellValueType.FORCE_STRING || style?.n?.pattern === '@'
    const value = replacedValue(cell, shown, pattern, replacement, asText)
    if (value === undefined) return null
    const text = typeof value === 'string' ? { t: CellValueType.STRING } : {}
    return { v: value as ICellData['v'], ...text }
  }

  const replaceAll = proto.replaceAll
  proto.replaceAll = async function (replacement) {
    const unitId = this._workbook.getUnitId()
    const state = stateOf(unitId)
    const query = this._query
    if (!state || !query) return replaceAll.call(this, replacement)
    const sheets = new Map<string, CellMatch[]>()
    for (const match of this._matches) {
      if (!match.replaceable) continue
      const list = sheets.get(match.range.subUnitId)
      if (list) list.push(match)
      else sheets.set(match.range.subUnitId, [match])
    }
    const formulas = query.findBy === FindBy.FORMULA
    const flags = query.caseSensitive ? 'g' : 'gi'
    const result = { success: 0, failure: 0 }
    const batch = injector.get(IUndoRedoService).__tempBatchingUndoRedo(unitId)
    try {
      for (const [sheetId, matches] of sheets) {
        const worksheet = this._workbook.getSheetBySheetId(sheetId)
        if (!worksheet) continue
        const cells = matches.flatMap((match) => {
          const { startRow: row, startColumn: column } = match.range.range
          const { findString = '' } = query
          const cell = this._getReplacedCellData(
            ...([match, worksheet, formulas, findString, replacement, flags] as const),
          )
          return cell ? [{ row, column, cell }] : []
        })
        const edits = editsRef.current
        const guard = effectiveSheetProtection(state, sheetId)
        const wide = cells.length >= MANY_REPLACEMENTS && edits && guard?.protected === false
        const done = wide
          ? edits.write({ unitId, sheetId }, writeOf(cells))
          : await commands.executeCommand<object, boolean>(SetRangeValuesCommand.id, {
              unitId,
              subUnitId: sheetId,
              value: matrixOf(cells),
            })
        result[done ? 'success' : 'failure'] += matches.length
      }
    } finally {
      batch.dispose()
    }
    return result
  }
}

interface ReplacedCell {
  readonly row: number
  readonly column: number
  readonly cell: ICellData
}

function matrixOf(cells: readonly ReplacedCell[]): Record<number, Record<number, ICellData>> {
  const matrix = new ObjectMatrix<ICellData>()
  for (const { row, column, cell } of cells) matrix.setValue(row, column, cell)
  return matrix.getMatrix() as Record<number, Record<number, ICellData>>
}

/** The replacements as one change: for every column its values and its formulas. */
export function writeOf(cells: readonly ReplacedCell[]): Omit<WriteChange, 'kind'> {
  const columns = new Map<number, ReplacedCell[]>()
  for (const one of cells) {
    const column = columns.get(one.column)
    if (column) column.push(one)
    else columns.set(one.column, [one])
  }
  const areas: CellSpan[] = []
  const contents: WriteChange['contents'][number][] = []
  const rich: (readonly [row: number, column: number, cell: ICellData])[] = []
  for (const [column, list] of columns) {
    list.sort((a, b) => a.row - b.row)
    const [startRow, endRow] = [list[0]!.row, list.at(-1)!.row]
    const span = { startRow, endRow, startColumn: column, endColumn: column }
    areas.push(span)
    const values = new Array<Value>(endRow - startRow + 1).fill(undefined)
    let fill: { startRow: number; endRow: number; formula: string } | null = null
    for (const { row, cell } of list) {
      if (cell.f) {
        const goesOn =
          fill?.endRow === row - 1 &&
          offsetFormulaRefs(fill.formula, row - fill.startRow, 0) === cell.f
        if (fill && goesOn) fill.endRow = row
        else {
          fill = { startRow: row, endRow: row, formula: cell.f }
          contents.push(
            Object.assign(fill, { startColumn: column, endColumn: column, value: null }),
          )
        }
      } else if (cell.p) rich.push([row, column, { p: Tools.deepClone(cell.p) } as ICellData])
      else values[row - startRow] = (cell.v ?? null) as Value
    }
    if (values.some((value) => value !== undefined)) {
      contents.push({
        ...span,
        value: null,
        values: { cells: values, width: 1, row: 0, column: 0 },
      })
    }
  }
  return { areas, contents, rich, formats: [] }
}
