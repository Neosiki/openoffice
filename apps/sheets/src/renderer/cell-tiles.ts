/**
 * Cells copied over a great many others as one change (wide-edits.ts): what a
 * paste and a fill do. The copied cells repeat over the target as often as they
 * fit; formulas move along, and what else goes with cells (merges, conditional
 * formats, validation) is handed on as whole ranges.
 */
import {
  IUniverInstanceService,
  Rectangle,
  Tools,
  type ICellData,
  type IMutationInfo,
  type IRange,
  type IStyleData,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  AddConditionalRuleMutation,
  ConditionalFormattingRuleModel,
  DeleteConditionalRuleMutation,
  DeleteConditionalRuleMutationUndoFactory,
  SetConditionalRuleMutation,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import {
  getDataValidationDiffMutations,
  SheetDataValidationModel,
} from '@univerjs/sheets-data-validation'
import {
  AddWorksheetMergeMutation,
  RangeProtectionRuleModel,
  RemoveWorksheetMergeMutation,
  SetSelectionsOperation,
} from '@univerjs/sheets'
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'

import type { Rows } from './cell-restyle'
import { plainCellValue, type RangeContent } from './edit-journal'
import { resolveSheetFormulaAt } from './formula-clipboard'
import type { CellSpan, FormulaRun } from './formula-runs'
import { growGridTo } from './grid-growth'
import { gridHasWorkbook, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { effectiveSheetProtection } from './sheet-protection'
import { formulaKeepsCache } from './univer-sync'
import type { StepMutations, WideEdits, WriteChange } from './wide-edits'

export interface Place {
  readonly unitId: string
  readonly subUnitId: string
}
export interface DiscreteRange {
  readonly rows: readonly number[]
  readonly cols: readonly number[]
}

/** The copied cells, by their place among `rows` and `cols`. */
export interface TileSource extends Place, DiscreteRange {
  readonly sheet: Worksheet
  cell(down: number, right: number): Nullable<ICellData>
  /** Its formula as it reads where it was copied. */
  formula(down: number, right: number): string | null
  /** The filled-down formula it is a part of. */
  run?(down: number, right: number): FormulaRun | undefined
}

export type Value = RangeContent['value'] | undefined

export interface Tiling {
  readonly source: TileSource
  readonly place: Place
  readonly target: DiscreteRange
  readonly content: boolean
  /** Without them the cells get the results. */
  readonly formulas: boolean
  /** Formats and merges, and the conditional formats. */
  readonly look: boolean
  readonly validation: boolean
  /** What a cell gets in place of a copied value, by its place in the target. */
  readonly valueAt?: (down: number, right: number) => Value
  /** What is selected afterwards; the selection stays without it. */
  readonly selection?: IRange
  readonly also?: readonly StepMutations[]
}

const NO_STEPS: StepMutations = { redos: [], undos: [] }

export interface CellTiler {
  /** The cells of a sheet as they are. */
  cellsOf(place: Place, range: DiscreteRange): TileSource | null
  /** Whether the open workbook takes wide changes to this sheet. */
  takes(place: Place): boolean
  /** Copies the cells as one step to undo; undefined: this is not the way for them. */
  tile(tiling: Tiling): boolean | undefined
}

/**
 * Whether content without formulas can go to a sheet as one change: the grid has
 * the whole workbook, and no cell there is protected, which wide edits do not ask.
 */
export function takesContent(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  unitId: string,
  sheetId: string,
): boolean {
  if (!state || !gridHasWorkbook(state) || unitId !== `file-${state.file.sha256}`) return false
  const rules = runtime.univer.__getInjector().get(RangeProtectionRuleModel)
  return (
    effectiveSheetProtection(state, sheetId)?.protected === false &&
    rules.getSubunitRuleList(unitId, sheetId).length === 0
  )
}

export function createCellTiler(ctx: {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly edits: WideEdits
}): CellTiler {
  const { runtime, lazyWorkbookRef, edits } = ctx
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const sheetAt = ({ unitId, subUnitId }: Place): Worksheet | undefined =>
    instances.getUnit<Workbook>(unitId)?.getSheetBySheetId(subUnitId) ?? undefined

  const rulesOf = ({ unitId, subUnitId }: Place): readonly IConditionFormattingRule[] =>
    injector.get(ConditionalFormattingRuleModel).getSubunitRules(unitId, subUnitId) ?? []

  const conditionalFormats = (
    { source, target, place }: Tiling,
    areas: readonly CellSpan[],
  ): StepMutations => {
    const [copied, there] = [rulesOf(source), rulesOf(place)]
    if (copied.length === 0 && there.length === 0) return NO_STEPS
    const left = there.map(
      (rule) => [rule, Rectangle.subtractMulti(rule.ranges, [...areas])] as const,
    )
    const ranges = new Map(left)
    const added: IConditionFormattingRule[] = []
    for (const rule of copied) {
      const tiled = tiledRanges(source, target, rule.ranges)
      if (tiled.length === 0) continue
      // `diffValue` tells whether two values are the same.
      const same = there.find((one) => Tools.diffValue(one.rule, rule.rule))
      if (same) ranges.set(same, Rectangle.mergeRanges([...ranges.get(same)!, ...tiled]))
      else {
        const model = injector.get(ConditionalFormattingRuleModel)
        const cfId = model.createCfId(place.unitId, place.subUnitId)
        added.push({ ...Tools.deepClone(rule), cfId, ranges: tiled })
      }
    }
    const redos: IMutationInfo[] = []
    const undos: IMutationInfo[] = []
    for (const [rule, now] of ranges) {
      if (sameRanges(rule.ranges, now)) continue
      const at = { ...place, cfId: rule.cfId }
      if (now.length === 0) {
        redos.push({ id: DeleteConditionalRuleMutation.id, params: at })
        undos.unshift(...DeleteConditionalRuleMutationUndoFactory(injector, at))
        continue
      }
      const set = (one: IConditionFormattingRule): IMutationInfo => ({
        id: SetConditionalRuleMutation.id,
        params: { ...at, rule: one },
      })
      redos.push(set({ ...rule, ranges: now }))
      undos.unshift(set(Tools.deepClone(rule)))
    }
    for (const rule of added) {
      redos.push({ id: AddConditionalRuleMutation.id, params: { ...place, rule } })
      const params = { ...place, cfId: rule.cfId }
      undos.unshift({ id: DeleteConditionalRuleMutation.id, params })
    }
    return { redos, undos }
  }

  const validation = (
    { source, target, place }: Tiling,
    areas: readonly CellSpan[],
  ): StepMutations => {
    const { unitId, subUnitId } = place
    const model = injector.get(SheetDataValidationModel)
    const copied = model.getRules(source.unitId, source.subUnitId)
    const there = model.getRules(unitId, subUnitId)
    if (copied.length === 0 && there.length === 0) return NO_STEPS
    const matrix = model.getRuleObjectMatrix(unitId, subUnitId).clone()
    // Cells copied without a rule leave none where they come.
    matrix.addRangeRules([{ id: '', ranges: areas.map((area) => ({ ...area })) }])
    const added = []
    for (const rule of copied) {
      const ranges = tiledRanges(source, target, rule.ranges)
      if (ranges.length === 0) continue
      const id = source.subUnitId === subUnitId ? rule.uid : `${source.subUnitId}-${rule.uid}`
      if (!there.some((one) => one.uid === id)) added.push({ ...rule, uid: id })
      matrix.addRangeRules([{ id, ranges }])
    }
    const { redoMutations, undoMutations } = getDataValidationDiffMutations(
      unitId,
      subUnitId,
      matrix.diffWithAddition(there, added.values()),
      injector,
      'patched',
      false,
    )
    return { redos: redoMutations, undos: undoMutations }
  }

  return {
    cellsOf(place, { rows, cols }) {
      const sheet = sheetAt(place)
      if (!sheet) return null
      const { unitId, subUnitId } = place
      const cells = sheet.getCellMatrix().getMatrix() as Rows
      const runs = lazyWorkbookRef.current?.live?.runs.get(subUnitId)
      return {
        ...{ unitId, subUnitId, sheet, rows, cols },
        cell: (down, right) => cells[rows[down]!]?.[cols[right]!],
        formula: (down, right) => {
          const [row, column] = [rows[down]!, cols[right]!]
          return resolveSheetFormulaAt(
            runtime,
            lazyWorkbookRef,
            unitId,
            subUnitId,
            sheet,
            row,
            column,
          )
        },
        run: (down, right) => runs?.runAt(rows[down]!, cols[right]!),
      }
    },

    takes({ unitId, subUnitId }) {
      const state = lazyWorkbookRef.current
      return (
        state !== null &&
        !state.formulaMode &&
        gridHasWorkbook(state) &&
        state.live?.ready === true &&
        unitId === `file-${state.file.sha256}` &&
        injector.get(RangeProtectionRuleModel).getSubunitRuleList(unitId, subUnitId).length === 0
      )
    },

    tile(tiling) {
      const { source, target, place, content, look } = tiling
      const sheet = sheetAt(place)
      const [top, bottom] = [target.rows[0], target.rows.at(-1)]
      const [first, last] = [target.cols[0], target.cols.at(-1)]
      if (!sheet || top === undefined || bottom === undefined) return undefined
      if (first === undefined || last === undefined) return undefined
      const areas = rowSpans(target.rows).map(([startRow, endRow]) => ({
        startRow,
        endRow,
        startColumn: first,
        endColumn: last,
      }))
      const merges = mergesOf(source, target, sheet, place, areas)
      if (!merges || (!look && (merges.first !== NO_STEPS || merges.then !== NO_STEPS))) {
        return undefined
      }
      if (!growGridTo(runtime, place.subUnitId, bottom + 1, last + 1)) return undefined
      const { contents, rich } = content ? contentsOf(tiling) : { contents: [], rich: [] }
      const formats = look ? formatsOf(source, target, sheet) : []
      const others = [
        merges.then,
        ...(look ? [conditionalFormats(tiling, areas)] : []),
        ...(tiling.validation ? [validation(tiling, areas)] : []),
        ...(tiling.also ?? []),
      ]
      const primary = {
        actualRow: top,
        actualColumn: first,
        startRow: top,
        endRow: top,
        startColumn: first,
        endColumn: first,
        isMerged: false,
        isMergedMainCell: false,
      }
      const { selection: range } = tiling
      const selected = range && {
        id: SetSelectionsOperation.id,
        params: { ...place, selections: [{ range, primary, style: null }] },
      }
      const at = { unitId: place.unitId, sheetId: place.subUnitId }
      return edits.write(
        at,
        { areas, contents, rich, formats },
        {
          first: merges.first,
          then: {
            redos: [...others.flatMap(({ redos }) => redos), ...(selected ? [selected] : [])],
            undos: [...others].reverse().flatMap(({ undos }) => undos),
          },
        },
      )
    },
  }
}

/** The rows and columns of a range. */
export function linesOf(range: CellSpan): DiscreteRange {
  const from = (first: number, last: number): number[] =>
    Array.from({ length: last - first + 1 }, (_line, at) => first + at)
  return {
    rows: from(range.startRow, range.endRow),
    cols: from(range.startColumn, range.endColumn),
  }
}

/** Rows in order as stretches. */
export function rowSpans(rows: readonly number[]): [first: number, last: number][] {
  const spans: [number, number][] = []
  for (const row of rows) {
    const last = spans.at(-1)
    if (last && last[1] === row - 1) last[1] = row
    else spans.push([row, row])
  }
  return spans
}

export const crosses = (a: CellSpan, b: CellSpan): boolean =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

const sameRanges = (a: readonly IRange[], b: readonly IRange[]): boolean =>
  a.length === b.length && a.every((range, at) => Rectangle.equals(range, b[at]!))

/** The content of the target's cells. */
export function contentsOf({
  source,
  target,
  formulas,
  valueAt,
}: Pick<Tiling, 'source' | 'target' | 'formulas' | 'valueAt'>): Pick<
  WriteChange,
  'contents' | 'rich'
> {
  type Content = WriteChange['contents'][number]
  const contents: Content[] = []
  const rich: (readonly [row: number, column: number, cell: ICellData])[] = []
  const [height, width] = [source.rows.length, source.cols.length]
  const [startColumn, columns] = [target.cols[0]!, target.cols.length]
  /// The formula of a copied cell as it reads in its new place.
  const formulaFor = (down: number, right: number, row: number, column: number): string | null => {
    const text = formulas ? source.formula(down, right) : null
    if (!text || formulaKeepsCache(text)) return null
    return offsetFormulaRefs(text, row - source.rows[down]!, column - source.cols[right]!)
  }
  const valueOf = (cell: Nullable<ICellData>): RangeContent['value'] =>
    (plainCellValue(cell?.v, cell?.t) as Value) ?? null
  let offset = 0
  for (const [startRow, endRow] of rowSpans(target.rows)) {
    const count = endRow - startRow + 1
    const cells = new Array<Value>(height === 1 && !valueAt ? 0 : count * columns)
    target.cols.forEach((column, at) => {
      const right = at % width
      const span = { startRow, endRow, startColumn: column, endColumn: column }
      if (height === 1 && !valueAt) {
        // One row over all of them is one content for each column.
        const cell = source.cell(0, right)
        const formula = formulaFor(0, right, startRow, column)
        if (formula) contents.push({ ...span, value: null, formula })
        else if (!cell?.p) contents.push({ ...span, value: valueOf(cell) })
        else for (let row = startRow; row <= endRow; row += 1) rich.push([row, column, cell])
        return
      }
      let last: { content: Content & { endRow: number }; run: FormulaRun | undefined; from: number }
      let open = false
      for (let step = 0; step < count; step += 1) {
        const down = (offset + step) % height
        const row = startRow + step
        const from = source.rows[down]!
        const cell = source.cell(down, right)
        const run = source.run?.(down, right)
        const goesOn = open && run !== undefined && last!.run === run && last!.from === from - 1
        const formula = goesOn ? '' : formulaFor(down, right, row, column)
        if (!goesOn && !formula) {
          open = false
          const value = valueAt?.(offset + step, at)
          if (value !== undefined) cells[step * columns + at] = value
          else if (cell?.p) rich.push([row, column, cell])
          else cells[step * columns + at] = valueOf(cell)
          continue
        }
        const same =
          goesOn ||
          (open &&
            offsetFormulaRefs(last!.content.formula!, row - last!.content.startRow, 0) === formula)
        if (same) {
          last!.content.endRow = row
          last!.run = run
          last!.from = from
          continue
        }
        const content = { ...span, startRow: row, endRow: row, value: null, formula: formula! }
        last = { content, run, from }
        contents.push(content)
        open = true
      }
    })
    offset += count
    if (cells.some((value) => value !== undefined)) {
      const values = { cells, width: columns, row: 0, column: 0 }
      const endColumn = startColumn + columns - 1
      contents.push({ startRow, endRow, startColumn, endColumn, value: null, values })
    }
  }
  return { contents, rich }
}

/** The formats of the target's cells, as ranges that have the same one. */
function formatsOf(
  source: TileSource,
  target: DiscreteRange,
  sheet: Worksheet,
): WriteChange['formats'] {
  const cells = source.sheet.getCellMatrix().getMatrix() as Rows
  const looks = new Map<string, IStyleData | null>()
  const keyOf = (down: number, right: number): string => {
    const [row, column] = [source.rows[down]!, source.cols[right]!]
    const own = source.cell(down, right)?.s ?? cells[row]?.[column]?.s
    const line = source.sheet.getRowStyle(row)
    const above = source.sheet.getColumnStyle(column)
    if (!own && !line && !above) return ''
    const name = (style: typeof own): string =>
      typeof style === 'object' ? JSON.stringify(style) : (style ?? '')
    const key = `${name(own)} ${name(line)} ${name(above)}`
    if (!looks.has(key)) {
      const cell = own ? { s: own } : null
      looks.set(key, source.sheet.getComposedCellStyleByCellData(row, column, cell))
    }
    return key
  }
  type Range = CellSpan & { endColumn: number; style: IStyleData | null }
  const [height, width] = [source.rows.length, source.cols.length]
  const ranges: Range[] = []
  let before = new Map<string, Range>()
  target.cols.forEach((column, at) => {
    const right = at % width
    const here: typeof before = new Map()
    // A cell without a format would show the one its new column has.
    const plain = sheet.getColumnStyle(column)
      ? sheet.getComposedCellStyleByCellData(-1, -1, null)
      : null
    for (let start = 0; start < target.rows.length;) {
      const key = keyOf(start % height, right)
      let end = start
      while (
        target.rows[end + 1] === target.rows[end]! + 1 &&
        (height === 1 || keyOf((end + 1) % height, right) === key)
      ) {
        end += 1
      }
      const [startRow, endRow] = [target.rows[start]!, target.rows[end]!]
      const name = `${startRow}:${endRow}:${key}:${plain === null}`
      // The same stretch in the column before makes one range with it.
      let range = before.get(name)
      if (range) range.endColumn = column
      else {
        const style = key === '' ? plain : looks.get(key)!
        range = { startRow, endRow, startColumn: column, endColumn: column, style }
        ranges.push(range)
      }
      here.set(name, range)
      start = end + 1
    }
    before = here
  })
  return ranges
}

/** Where ranges of the copied sheet come to be, as far as they were copied. */
export function tiledRanges(
  source: DiscreteRange,
  target: DiscreteRange,
  ranges: readonly IRange[],
): IRange[] {
  const tiled: IRange[] = []
  const pick = (from: readonly number[], to: readonly number[], first: number, last: number) =>
    rowSpans(
      to.filter((_line, at) => {
        const line = from[at % from.length]!
        return line >= first && line <= last
      }),
    )
  for (const range of ranges) {
    const columns = pick(source.cols, target.cols, range.startColumn, range.endColumn)
    if (columns.length === 0) continue
    for (const [startRow, endRow] of pick(source.rows, target.rows, range.startRow, range.endRow)) {
      for (const [startColumn, endColumn] of columns) {
        tiled.push({ startRow, endRow, startColumn, endColumn })
      }
    }
  }
  return tiled.length > 0 ? Rectangle.mergeRanges(tiled) : []
}

/** The merges to undo in the target and the copied ones to make there; null: this is not the way. */
function mergesOf(
  source: TileSource,
  target: DiscreteRange,
  sheet: Worksheet,
  place: Place,
  areas: readonly CellSpan[],
): { first: StepMutations; then: StepMutations } | null {
  const inside = (merge: CellSpan, area: CellSpan): boolean =>
    merge.startRow >= area.startRow &&
    merge.endRow <= area.endRow &&
    merge.startColumn >= area.startColumn &&
    merge.endColumn <= area.endColumn
  const there = sheet.getMergeData().filter((merge) => areas.some((area) => crosses(merge, area)))
  if (there.some((merge) => !areas.some((area) => inside(merge, area)))) return null
  const spans = rowSpans(source.rows)
  const copied = {
    startRow: source.rows[0]!,
    endRow: source.rows.at(-1)!,
    startColumn: source.cols[0]!,
    endColumn: source.cols.at(-1)!,
  }
  const merges = source.sheet.getMergeData().filter((merge) => crosses(merge, copied))
  // Rows a filter left out would tear a merge apart.
  const torn =
    spans.length > 1 || areas.length > 1 || merges.some((merge) => !inside(merge, copied))
  if (merges.length > 0 && torn) return null
  const made: IRange[] = []
  for (let down = 0; down < target.rows.length; down += source.rows.length) {
    for (let right = 0; right < target.cols.length; right += source.cols.length) {
      const rows = target.rows[down]! - copied.startRow
      const columns = target.cols[right]! - copied.startColumn
      for (const merge of merges) {
        if (merge.endRow + rows > target.rows.at(-1)!) continue
        if (merge.endColumn + columns > target.cols.at(-1)!) continue
        made.push({
          startRow: merge.startRow + rows,
          endRow: merge.endRow + rows,
          startColumn: merge.startColumn + columns,
          endColumn: merge.endColumn + columns,
        })
      }
    }
  }
  const step = (redo: string, undo: string, ranges: readonly IRange[]): StepMutations => {
    if (ranges.length === 0) return NO_STEPS
    const params = () => ({ ...place, ranges: ranges.map((range) => ({ ...range })) })
    return { redos: [{ id: redo, params: params() }], undos: [{ id: undo, params: params() }] }
  }
  const [add, remove] = [AddWorksheetMergeMutation.id, RemoveWorksheetMergeMutation.id]
  return { first: step(remove, add, there), then: step(add, remove, made) }
}
