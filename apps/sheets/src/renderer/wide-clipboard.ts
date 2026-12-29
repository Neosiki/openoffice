/**
 * Copying and pasting a great many cells.
 *
 * Univer's clipboard makes several objects for every cell on the way out and
 * again on the way in. From `WIDE_CELLS` on the copy is written by wide-copy.ts,
 * and a paste of cells from this workbook is one change (cell-tiles.ts), filled
 * from what the cells hold at that moment.
 */
import {
  CommandType,
  generateRandomId,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  ObjectMatrix,
  RANGE_TYPE,
  sequenceExecute,
  type ICellData,
  type IRange,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'
import { SHEET_CONDITIONAL_FORMATTING_PLUGIN } from '@univerjs/preset-sheets-conditional-formatting'
import { IClipboardInterfaceService } from '@univerjs/preset-sheets-core'
import { DATA_VALIDATION_PLUGIN_NAME } from '@univerjs/sheets-data-validation'
import { MoveRangeCommand, SheetsSelectionsService } from '@univerjs/sheets'
import {
  COPY_TYPE,
  IMarkSelectionService,
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_COPY,
  PREDEFINED_HOOK_NAME_PASTE,
  type IPasteHookValueType,
  type ISheetClipboardHook,
} from '@univerjs/sheets-ui'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import { createCellTiler, crosses, type Place, type TileSource } from './cell-tiles'
import { anchorTileExpansion } from './clipboard-anchor-tile'
import { resolveSheetFormulaAt } from './formula-clipboard'
import { copiedRows, hasGaps } from './filtered-copy'
import { heldCells } from './held-cells'
import type { CellSpan } from './formula-runs'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { formulaKeepsCache } from './univer-sync'
import {
  clipboardText,
  copiedCells,
  lastContentRow,
  lateCells,
  type CopyContent,
  type CopySource,
} from './wide-copy'
import { cellsIn, WIDE_CELLS, type StepMutations, type WideEdits } from './wide-edits'

interface CachedCopy extends Place {
  readonly range: { readonly rows: number[]; readonly cols: number[] }
  readonly matrix: ObjectMatrix<ICellData> | null
  readonly copyType: COPY_TYPE
}

/// Univer keeps these to itself.
interface ClipboardInternals {
  generateCopyContent(
    unitId: string,
    subUnitId: string,
    range: IRange,
    options?: { copyType?: COPY_TYPE; copyHookType?: string },
  ): CopyContent | null
  getClipboardHooks(): ISheetClipboardHook[]
  paste(item: ClipboardItem, pasteType?: IPasteHookValueType): Promise<boolean>
  legacyPaste(html?: string, text?: string, files?: File[]): Promise<boolean>
  rePasteWithPasteType(type: keyof typeof PREDEFINED_HOOK_NAME_PASTE): boolean
  updatePasteOptionsCache(cache: unknown): void
  setShowMenu(show: boolean): void
  _pasteInternal(copyId: string, pasteType: IPasteHookValueType): Promise<boolean>
  _pasteUSM(
    data: { readonly cellMatrix: ObjectMatrix<ICellData> | null },
    target: unknown,
    pasteType: IPasteHookValueType,
    source?: Omit<CachedCopy, 'matrix'>,
  ): boolean
  readonly _pasteOptionsCache$: { getValue(): object | null }
  _copyContentCache: {
    get(id: string): CachedCopy | undefined
    set(id: string, copy: CachedCopy): void
  }
  /** The moving dashes about the copied cells. */
  _copyMarkId: string | null
}

export interface WideClipboardContext {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly edits: WideEdits
  /** The copy was too large to carry formats to other programs. */
  readonly onPlainOnly: (cells: number) => void
}

const { DEFAULT_PASTE, SPECIAL_PASTE_VALUE, SPECIAL_PASTE_FORMULA, SPECIAL_PASTE_FORMAT } =
  PREDEFINED_HOOK_NAME_PASTE
/** What a paste takes from the copied cells. */
const PASTES: Readonly<
  Record<string, { content: boolean; formulas: boolean; look: boolean } | undefined>
> = {
  [DEFAULT_PASTE]: { content: true, formulas: true, look: true },
  [SPECIAL_PASTE_VALUE]: { content: true, formulas: false, look: false },
  [SPECIAL_PASTE_FORMULA]: { content: true, formulas: true, look: false },
  [SPECIAL_PASTE_FORMAT]: { content: false, formulas: false, look: true },
}

/// These go over every cell to find out which rules it has.
const RULES_BY_CELL = new Set([SHEET_CONDITIONAL_FORMATTING_PLUGIN, DATA_VALIDATION_PLUGIN_NAME])
/// The parts of a paste that have to do with pictures.
const PICTURES = new Set(['SHEET_IMAGE_UI_PLUGIN', 'SHEET_DRAWING_GROUP'])
/// Mutations that take cells elsewhere, or away.
const MOVES_CELLS = /^sheet\.mutation\.(?:insert|remove|delete|move|reorder)-/

export function installWideClipboard(ctx: WideClipboardContext): { dispose(): void } {
  const { runtime, lazyWorkbookRef } = ctx
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const instances = injector.get(IUniverInstanceService)
  const service = injector.get(ISheetClipboardService) as unknown as ClipboardInternals
  const system = injector.get(IClipboardInterfaceService)
  const tiler = createCellTiler(ctx)

  const sheetAt = ({ unitId, subUnitId }: Place): Worksheet | undefined =>
    instances.getUnit<Workbook>(unitId)?.getSheetBySheetId(subUnitId) ?? undefined

  // --------------------------------------------------------------- the copy

  interface Watched extends Place {
    readonly range: CellSpan
    readonly cells: ReturnType<typeof lateCells>
  }
  /// Copies whose cells are still read from the sheet.
  const watched = new Map<string, Watched>()
  /// The last copy, if it went without its HTML: only the text tells it apart.
  let plainCopy: { copyId: string; text: string } | null = null

  const copyWide = (
    place: Place,
    sheet: Worksheet,
    range: IRange,
    copyType: COPY_TYPE,
  ): CopyContent => {
    const { unitId, subUnitId } = place
    const hooks = service.getClipboardHooks()
    const first = { ...range, endRow: range.startRow, endColumn: range.startColumn }
    for (const hook of hooks) {
      hook.onBeforeCopy?.(unitId, subUnitId, RULES_BY_CELL.has(hook.id) ? first : range, copyType)
    }
    const rows = copiedRows(hooks, unitId, subUnitId, range)
    const width = range.endColumn - range.startColumn + 1
    const cols = Array.from({ length: width }, (_column, right) => range.startColumn + right)
    const whole = range.rangeType === RANGE_TYPE.COLUMN || range.rangeType === RANGE_TYPE.ALL
    const workbook = instances.getUnit<Workbook>(unitId)!
    const source: CopySource = {
      ...{ sheet, rows, cols },
      held: heldCells(runtime, lazyWorkbookRef.current, workbook, sheet, range),
      lastRow: lastContentRow(sheet, range, whole),
      formulaAt: (row, column) =>
        resolveSheetFormulaAt(runtime, lazyWorkbookRef, unitId, subUnitId, sheet, row, column),
      own: hooks.find((hook) => hook.id === PREDEFINED_HOOK_NAME_COPY.DEFAULT_COPY),
    }
    const copyId = generateRandomId(6)
    const text = clipboardText(
      hasGaps(rows) ? { ...source, formulaAt: () => null } : source,
      copyId,
    )
    for (const hook of hooks) hook.onAfterCopy?.()
    const cells = lateCells(() => copiedCells(source, formulaKeepsCache))
    watched.set(copyId, { ...place, range, cells })
    plainCopy = text.html === '' ? { copyId, text: text.plain } : null
    if (plainCopy) ctx.onPlainOnly(rows.length * cols.length)
    return { copyId, ...text, matrixFragment: cells.matrix, discreteRange: { rows, cols } }
  }

  /// What was cut: all of the range, the rows a filter hides as well.
  let cut: { readonly copyId: string; readonly range: IRange } | null = null

  const originalContent = service.generateCopyContent.bind(service)
  service.generateCopyContent = (unitId, subUnitId, range, options = {}) => {
    const { DEFAULT_COPY } = PREDEFINED_HOOK_NAME_COPY
    const { copyType = COPY_TYPE.COPY, copyHookType = DEFAULT_COPY } = options
    const sheet = sheetAt({ unitId, subUnitId })
    const isWide = sheet && copyHookType === DEFAULT_COPY && cellsIn(range) >= WIDE_CELLS
    if (!isWide) plainCopy = null
    const content = isWide
      ? copyWide({ unitId, subUnitId }, sheet, range, copyType)
      : originalContent(unitId, subUnitId, range, options)
    if (content) cut = copyType === COPY_TYPE.CUT ? { copyId: content.copyId, range } : null
    return content
  }

  const write = system.write.bind(system)
  system.write = (text, html, ...rest) =>
    html === '' ? system.writeText(text) : write(text, html, ...rest)

  /// What the copied cells hold has to be known before something else is there.
  const watching = commands.beforeCommandExecuted(({ id, type, params }) => {
    if (watched.size === 0 || type !== CommandType.MUTATION) return
    for (const [copyId, copy] of watched) {
      const over = copy.cells.taken || !service._copyContentCache.get(copyId) || !sheetAt(copy)
      if (!over && !changesCells(id, params, copy)) continue
      if (!over) copy.cells.take()
      watched.delete(copyId)
    }
  })

  // -------------------------------------------------------------- the paste

  const sourceOf = (copyId: string, cached: CachedCopy): TileSource | null => {
    const { unitId, subUnitId, range, matrix } = cached
    if (watched.get(copyId)?.cells.taken === false) return tiler.cellsOf(cached, range)
    const sheet = sheetAt(cached)
    if (!sheet || !matrix) return null
    const model = injector.get(FormulaDataModel)
    return {
      ...{ unitId, subUnitId, sheet, rows: range.rows, cols: range.cols },
      cell: (down, right) => matrix.getValue(down, right),
      formula: (down, right) => {
        const { f, si } = matrix.getValue(down, right) ?? {}
        if (f || !si) return f || null
        const [row, column] = [range.rows[down]!, range.cols[right]!]
        return model.getFormulaStringByCell(row, column, subUnitId, unitId) ?? null
      },
    }
  }

  /** The rows and columns the copied cells go to: all of the selected, if they fit there evenly. */
  const targetOf = (source: TileSource, sheet: Worksheet) => {
    const selected = injector.get(SheetsSelectionsService).getCurrentLastSelection()?.range
    if (!selected) return null
    const bounds = { rowCount: sheet.getRowCount(), columnCount: sheet.getColumnCount() }
    const [height, width] = [source.rows.length, source.cols.length]
    const range = anchorTileExpansion(selected, height, width, bounds) ?? selected
    const rows: number[] = []
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      if (!sheet.getRowFiltered(row)) rows.push(row)
    }
    const columns = range.endColumn - range.startColumn + 1
    const evenly = rows.length > 0 && rows.length % height === 0 && columns % width === 0
    if (!evenly) {
      rows.length = Math.min(rows.length, height)
      for (let row = range.endRow + 1; rows.length < height; row += 1) {
        if (!sheet.getRowFiltered(row)) rows.push(row)
      }
    }
    // Whole columns that do not go to the top end below the sheet, in blank cells.
    while (rows.length > 0 && rows.at(-1)! >= MAX_GRID_ROWS) {
      const down = (rows.length - 1) % height
      if (source.cols.some((_column, right) => !isBlank(source.cell(down, right)))) return null
      rows.pop()
    }
    const count = evenly ? columns : width
    if (rows.length === 0 || range.startColumn + count > MAX_GRID_COLUMNS) return null
    const cols = Array.from({ length: count }, (_column, right) => range.startColumn + right)
    return { rows, cols }
  }

  const pictures = (
    source: TileSource,
    target: { rows: number[]; cols: number[] },
    place: Place,
    pasteType: IPasteHookValueType,
  ): StepMutations[] => {
    const { unitId, subUnitId, rows, cols } = source
    const from = { unitId, subUnitId, range: { rows: [...rows], cols: [...cols] } }
    const payload = { copyType: COPY_TYPE.COPY, pasteType }
    return service.getClipboardHooks().flatMap((hook) => {
      if (!PICTURES.has(hook.id)) return []
      const made = hook.onPasteCells?.(
        from,
        { ...place, range: target },
        new ObjectMatrix(),
        payload,
      )
      return made ? [made] : []
    })
  }

  let lastPaste: { copyId: string; step: unknown } | null = null

  /// See filtered-copy.ts.
  const takesValues = (copy: Pick<CachedCopy, 'copyType' | 'range'>, pasteType: string): boolean =>
    pasteType === DEFAULT_PASTE && copy.copyType !== COPY_TYPE.CUT && hasGaps(copy.range.rows)

  const pasteWide = (copyId: string, pasteType: IPasteHookValueType): boolean | undefined => {
    const cached = service._copyContentCache.get(copyId)
    if (!PASTES[pasteType] || !cached || cached.copyType === COPY_TYPE.CUT) return undefined
    const kind = { ...PASTES[pasteType] }
    if (takesValues(cached, pasteType)) kind.formulas = false
    const sheet = instances.getUnit<Workbook>(cached.unitId)?.getActiveSheet()
    const source = sourceOf(copyId, cached)
    if (!sheet || !source) return undefined
    const place = { unitId: cached.unitId, subUnitId: sheet.getSheetId() }
    const target = targetOf(source, sheet)
    if (!target || target.rows.length * target.cols.length < WIDE_CELLS) return undefined
    if (!tiler.takes(place)) return undefined
    const pasted = tiler.tile({
      ...{ source, place, target },
      ...kind,
      validation: pasteType === DEFAULT_PASTE,
      also: pasteType === DEFAULT_PASTE ? pictures(source, target, place, pasteType) : [],
      selection: {
        startRow: target.rows[0]!,
        endRow: target.rows.at(-1)!,
        startColumn: target.cols[0]!,
        endColumn: target.cols.at(-1)!,
      },
    })
    if (!pasted) return pasted
    lastPaste = { copyId, step: injector.get(IUndoRedoService).pitchTopUndoElement() }
    service.updatePasteOptionsCache({
      target: { ...place, pastedRange: target },
      cellMatrix: new ObjectMatrix(),
      rowProperties: [],
      colProperties: [],
      pasteType,
      source: { ...cached, copyId },
    })
    service.setShowMenu(true)
    return true
  }

  /// Cut cells go to where they are pasted, with the formulas that name them.
  const pasteCut = (copyId: string): Promise<boolean> | undefined => {
    const cached = service._copyContentCache.get(copyId)
    if (cached?.copyType !== COPY_TYPE.CUT || !cached.matrix) return undefined
    const { unitId, subUnitId: fromSubUnitId, range } = cached
    const sheet = instances.getUnit<Workbook>(unitId)?.getActiveSheet()
    const selected = injector.get(SheetsSelectionsService).getCurrentLastSelection()?.range
    if (!sheet || !selected || cut?.copyId !== copyId) return undefined
    const place = { unitId, subUnitId: sheet.getSheetId() }
    // Univer's own paste has the rest, but does nothing where rows are left out.
    const isOurs = tiler.takes(place) && tiler.takes(cached)
    if (!isOurs && !hasGaps(range.rows)) return undefined
    const { startRow: top, endRow, startColumn: left, endColumn } = cut.range
    const fromRange = { startRow: top, endRow, startColumn: left, endColumn }
    const [startRow, startColumn] = [selected.startRow || 0, selected.startColumn || 0]
    const toRange = {
      startRow,
      endRow: startRow + endRow - top,
      startColumn,
      endColumn: startColumn + endColumn - left,
    }
    const params = {
      ...{ fromRange, toRange, fromUnitId: unitId, fromSubUnitId },
      ...{ toUnitId: unitId, toSubUnitId: place.subUnitId },
    }
    return commands.executeCommand<object, boolean>(MoveRangeCommand.id, params).then((moved) => {
      // They can be pasted once.
      if (moved) service._copyContentCache.set(copyId, { ...cached, matrix: null })
      if (moved && service._copyMarkId) {
        injector.get(IMarkSelectionService).removeShape(service._copyMarkId)
        service._copyMarkId = null
      }
      return moved
    })
  }

  const originalPaste = service._pasteInternal.bind(service)
  service._pasteInternal = async (copyId, pasteType) => {
    lastPaste = null
    return pasteCut(copyId) ?? pasteWide(copyId, pasteType) ?? originalPaste(copyId, pasteType)
  }

  const originalCells = service._pasteUSM.bind(service)
  service._pasteUSM = (data, target, pasteType, source) => {
    if (!data.cellMatrix || !source || !takesValues(source, pasteType)) {
      return originalCells(data, target, pasteType, source)
    }
    const cellMatrix = new ObjectMatrix<ICellData>()
    data.cellMatrix.forValue((row, column, { f: _f, si: _si, ...cell }) => {
      cellMatrix.setValue(row, column, cell)
    })
    const pasted = originalCells({ ...data, cellMatrix }, target, pasteType, source)
    // The menu beside the paste has the formulas too.
    const options = service._pasteOptionsCache$.getValue()
    if (pasted && options) {
      service.updatePasteOptionsCache({ ...options, cellMatrix: data.cellMatrix })
    }
    return pasted
  }

  /// The menu beside a paste: the same cells once more, in another way.
  const originalAgain = service.rePasteWithPasteType.bind(service)
  service.rePasteWithPasteType = (type) => {
    const undoRedo = injector.get(IUndoRedoService)
    const top = undoRedo.pitchTopUndoElement()
    if (!lastPaste || !top || lastPaste.step !== top) return originalAgain(type)
    const { copyId } = lastPaste
    if (!sequenceExecute(top.undoMutations, commands).result) return false
    undoRedo.popUndoToRedo()
    void service._pasteInternal(copyId, PREDEFINED_HOOK_NAME_PASTE[type])
    return true
  }

  const isPlainCopy = (text: string | undefined): boolean =>
    plainCopy !== null && text?.replace(/\r\n/g, '\n') === plainCopy.text
  /// The copy of this app that is on the clipboard.
  const ownCopy = (html: string | undefined, text: string | undefined): string | undefined => {
    const copyId = html
      ? COPY_ID.exec(html)?.[1]
      : isPlainCopy(text)
        ? plainCopy!.copyId
        : undefined
    return copyId && service._copyContentCache.get(copyId) ? copyId : undefined
  }
  const originalLegacy = service.legacyPaste.bind(service)
  service.legacyPaste = (html, text, files) => {
    const copyId = files ? undefined : ownCopy(html, text)
    return copyId
      ? service._pasteInternal(copyId, DEFAULT_PASTE)
      : originalLegacy(html, text, files)
  }
  const originalItem = service.paste.bind(service)
  service.paste = async (item, pasteType = DEFAULT_PASTE) => {
    if (plainCopy && !item.types.includes('text/html') && item.types.includes('text/plain')) {
      const text = await (await item.getType('text/plain')).text()
      if (isPlainCopy(text)) return service._pasteInternal(plainCopy.copyId, pasteType)
    }
    return originalItem(item, pasteType)
  }

  return {
    dispose() {
      watching.dispose()
      service.generateCopyContent = originalContent
      service._pasteInternal = originalPaste
      service._pasteUSM = originalCells
      service.rePasteWithPasteType = originalAgain
      service.legacyPaste = originalLegacy
      service.paste = originalItem
      system.write = write
    },
  }
}

/// It stands in the table's tag, which comes before the cells.
const COPY_ID = /<table data-copy-id="([^"\s]+)"/

const isBlank = (cell: Nullable<ICellData>): boolean =>
  !cell || ((cell.v ?? cell.p ?? cell.f ?? cell.si ?? null) === null && !cell.s)

/** Whether a mutation gives cells of the copied range other content. */
function changesCells(
  id: string,
  params: unknown,
  { unitId, subUnitId, range }: Place & { readonly range: CellSpan },
): boolean {
  const given = (params ?? {}) as Partial<Place> & {
    cellValue?: Record<number, Record<number, unknown>>
    edit?: { change: { areas?: CellSpan[]; spans?: CellSpan[]; span?: CellSpan } }
  }
  if (given.unitId !== undefined && given.unitId !== unitId) return false
  if (MOVES_CELLS.test(id)) return true
  if (given.subUnitId !== subUnitId) return false
  if (given.edit) {
    const { areas, spans, span } = given.edit.change
    return (areas ?? spans ?? (span ? [span] : [])).some((one) => crosses(one, range))
  }
  for (const [row, cells] of Object.entries(given.cellValue ?? {})) {
    if (Number(row) < range.startRow || Number(row) > range.endRow) continue
    for (const column in cells) {
      if (Number(column) >= range.startColumn && Number(column) <= range.endColumn) return true
    }
  }
  return false
}
