/**
 * Univer rebuilds every header "unhide" arrow (one shape per hidden run, each
 * disposal scheduling its own MessageChannel task) on every skeleton change.
 * A streamed load of a filtered sheet with a thousand hidden runs therefore
 * paid a full rebuild per chunk. Coalesce the rebuilds so a burst of skeleton
 * changes ends in one.
 */
import {
  BooleanNumber,
  IUniverInstanceService,
  UniverInstanceType,
  Worksheet,
  type IRowData,
  type Workbook,
} from '@univerjs/core'
import {
  FormulaDataModel,
  IDefinedNamesService,
  IFormulaCurrentConfigService,
} from '@univerjs/engine-formula'
import { TableManager } from '@univerjs/sheets-table'
import {
  RangeProtectionRuleModel,
  SheetPermissionCheckController,
  SheetRangeThemeModel,
} from '@univerjs/sheets'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import type { UniverRuntime } from './univer-state'
import { HeaderUnhideRenderController } from '@univerjs/sheets-ui'

const HEADER_UNHIDE_SETTLE_MS = 120

let installed = false

export function installHeaderUnhideDebounce(): void {
  if (installed) return
  installed = true
  const proto = HeaderUnhideRenderController.prototype as any
  const origUpdate = proto._update
  const pending = new WeakMap<object, ReturnType<typeof setTimeout>>()
  proto._update = function (workbook: unknown, worksheet: unknown) {
    const timer = pending.get(this)
    if (timer !== undefined) clearTimeout(timer)
    pending.set(
      this,
      setTimeout(() => {
        pending.delete(this)
        if (this._disposed) return
        origUpdate.call(this, workbook, worksheet)
      }, HEADER_UNHIDE_SETTLE_MS),
    )
  }
}

/** Alternating range styles are the only consumers of the full-sheet row
 * visibility cache. On large sheets without range styles, leave the cache
 * uninitialized so registering the first rule still builds it on demand. */
export function installRangeThemeVisibilityGate(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const themes = injector.get(SheetRangeThemeModel)
  const original = themes.refreshSheetRowVisibleFuncSet
  const cache = (
    themes as unknown as {
      _rowVisibleFuncSet?: Map<string, Map<string, Set<number>>>
    }
  )._rowVisibleFuncSet
  if (!cache) return
  themes.refreshSheetRowVisibleFuncSet = (unitId, subUnitId) => {
    const sheet = instances.getUniverSheetInstance(unitId)?.getSheetBySheetId(subUnitId)
    if (
      sheet &&
      sheet.getRowCount() >= 100_000 &&
      !themes.getRegisteredRangeThemeStyle({
        unitId,
        subUnitId,
        range: {
          startRow: 0,
          endRow: sheet.getRowCount() - 1,
          startColumn: 0,
          endColumn: sheet.getColumnCount() - 1,
        },
      })
    ) {
      cache.get(unitId)?.delete(subUnitId)
      return
    }
    original.call(themes, unitId, subUnitId)
  }
}

interface FormulaWrite {
  readonly unitId?: string
  readonly value: { readonly f?: string | null }
}

/** Before a typed formula is taken, Univer looks at every cell it refers to for
 * a range that must not be viewed: seconds where that is a column of half a
 * million. There is none without a protection rule, and then the first cell of
 * each reference answers for the others. */
export function installFormulaPermissionShortcut(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const rules = injector.get(RangeProtectionRuleModel)
  const controller = injector.get(SheetPermissionCheckController) as unknown as {
    _permissionCheckWithFormula(params: FormulaWrite): boolean
  }
  const original = controller._permissionCheckWithFormula
  controller._permissionCheckWithFormula = (params) => {
    const { f } = params.value
    const workbook = params.unitId
      ? instances.getUnit<Workbook>(params.unitId)
      : instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
    const unitId = workbook?.getUnitId()
    const isRuled = workbook
      ?.getSheets()
      .some((sheet) => rules.getSubunitRuleList(unitId!, sheet.getSheetId()).length > 0)
    if (!f || !unitId || isRuled) return original.call(controller, params)
    if (injector.get(IDefinedNamesService).getValueByName(unitId, f.slice(1))) return true
    const first = f.replace(/(\$?[A-Z]{1,3}\$?\d+):\$?[A-Z]{1,3}\$?\d+/gi, '$1')
    return original.call(controller, { ...params, value: { ...params.value, f: first } })
  }
}

/** Every calculation of the engine is told the hidden rows of all sheets, which
 * Univer lists first: half a million rows for one typed formula. Only SUBTOTAL
 * and AGGREGATE want to know, so here each row is looked up when they ask. They
 * also search the filtered rows once for every cell, which takes minutes where
 * a filter leaves out most of a large sheet; here that is a lookup too. */
export function installHiddenRowLookup(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const hidden: Partial<IRowData> = { hd: BooleanNumber.TRUE }
  const rowsOf = (sheet: Worksheet): Record<number, Partial<IRowData>> =>
    new Proxy<Record<number, Partial<IRowData>>>(
      {},
      {
        get: (_rows, row) =>
          typeof row === 'string' && !sheet.getRowVisible(Number(row)) ? hidden : undefined,
      },
    )
  injector.get(FormulaDataModel).getHiddenRowsFiltered = () =>
    Object.fromEntries(
      instances
        .getAllUnitsForType<Workbook>(UniverInstanceType.UNIVER_SHEET)
        .map((workbook) => [
          workbook.getUnitId(),
          Object.fromEntries(
            workbook.getSheets().map((sheet) => [sheet.getSheetId(), rowsOf(sheet)]),
          ),
        ]),
    )
  const config = injector.get(IFormulaCurrentConfigService)
  const { getFilteredOutRows } = config
  config.getFilteredOutRows = (...range) => {
    const rows = getFilteredOutRows.apply(config, range)
    const known = new Set(rows)
    rows.includes = (row) => known.has(row)
    return rows
  }
}

/** What asks whether a filter hides a row. */
interface RowFilterSources {
  readonly filters: SheetsFilterService
  readonly tables: { _tableMap?: Map<string, Map<string, RowFilteringTable>> }
}
interface RowFilteringTable {
  getSubunitId(): string
  getTableFilters(): { getFilterOutRows(): ReadonlySet<number> | undefined }
}

let rowFilterSources: RowFilterSources | null = null

/** The row layout, a calculation and every command on a range ask for each row
 * whether a filter hides it. Univer answers through the interceptor chain and
 * a key built from the unit and sheet ids, a few microseconds a row and
 * seconds over a sheet of half a million. The two things that hide rows, the
 * sheet's filter and its tables' filters, are asked directly here; a sheet
 * whose table filters something still goes the long way. */
export function installRowFilterShortcut(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const tables = injector.get(TableManager) as unknown as RowFilterSources['tables']
  const first = rowFilterSources === null
  rowFilterSources = { filters: injector.get(SheetsFilterService), tables }
  if (!first) return
  const proto = Worksheet.prototype
  const original = proto.getRowFiltered
  const filtered = function (this: Worksheet, row: number): boolean {
    const { filters, tables } = rowFilterSources!
    if (!tables._tableMap) return original.call(this, row)
    const unitId = this.getUnitId()
    const sheetId = this.getSheetId()
    for (const table of tables._tableMap.get(unitId)?.values() ?? []) {
      if (table.getSubunitId() !== sheetId) continue
      if (table.getTableFilters().getFilterOutRows()?.size) return original.call(this, row)
    }
    return filters.getFilterModel(unitId, sheetId)?.isRowFiltered(row) ?? false
  }
  proto.getRowFiltered = filtered
  proto.isRowFiltered = filtered
}
