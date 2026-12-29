/// CSV export of the active sheet: the texts of its cells (number formats
/// applied, formula results, values only), Excel-style quoting, CRLF rows. The
/// main process runs the loss warning + save dialog and writes UTF-8 with a BOM
/// so Excel reopens it correctly.
///
/// The texts come from the cells and not from the view. The view fits them into
/// the columns, and a file saved from it had 1.23E+09 where the cell, and the
/// file before, had 1234567890.

import type { ICellData, Nullable } from '@univerjs/core'

import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { Rows } from './cell-restyle'
import { cachedFallbackValue } from './formula-cached-fallback'
import { settleFormulas } from './formula-settle'
import { isLoadedWhole } from './full-load'
import { t } from './i18n/locale'
import { shownTextReader } from './shown-text'
import { showToast } from './toast-bus'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from './univer-state'
import { neutralizeCsvFormulaField } from '@genoffice/xlsx-gateway/domain/csv-formula-guard'

/** The App refs/state the CSV export needs; built fresh per call. */
export interface CsvExportContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  setMessage: (message: string) => void
  /// Routes into the regular Save As flow when the user picks "Save as .xlsx"
  /// in the formula-loss warning.
  requestSaveAs: () => void
}

/** The CSV export's formula-neutralization preference: off by default —
    accounting text ("-"), social handles ("@handle") and negative currency
    keep their bytes, and the plain CSV save never rewrites a cell. Only the
    explicit Export ▸ CSV command consults it. */
export const CSV_NEUTRALIZE_KEY = 'aisheets.csv-neutralize-formulas'

export function csvNeutralizeFormulasEnabled(
  storage: Pick<Storage, 'getItem'> = globalThis.localStorage,
): boolean {
  return storage.getItem(CSV_NEUTRALIZE_KEY) === '1'
}

export function csvField(text: string, neutralizeFormulas = false): string {
  const normalized = text.replace(/\r\n|\r/g, '\n')
  // formula-injection guard, shared with the CLI's writer (xlsx-gateway
  // domain/csv-formula-guard): opt-in, and limited to the shapes the next app
  // actually evaluates — a leading =, @/ +/- followed by a function call, or
  // the DDE program|topic!cell form. Ordinary data never gains the apostrophe
  // (Excel does not hide it on CSV open; pandas and DB imports read it as
  // data).
  const guarded = neutralizeFormulas ? neutralizeCsvFormulaField(normalized) : normalized
  return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

export function csvFromDisplayRows(
  rows: readonly (readonly string[])[],
  neutralizeFormulas = false,
): string {
  return rows
    .map((row) => row.map((cell) => csvField(cell, neutralizeFormulas)).join(',') + '\r\n')
    .join('')
}

/// The rows of a sheet as CSV; 'too-large' when the text exceeds the IPC cap.
export function csvOf(
  rowCount: number,
  columnCount: number,
  textAt: (row: number, column: number) => string,
  neutralizeFormulas = false,
): string | 'too-large' {
  const parts: string[] = []
  let length = 0
  for (let row = 0; row < rowCount; row += 1) {
    let line = ''
    for (let column = 0; column < columnCount; column += 1) {
      if (column > 0) line += ','
      line += csvField(textAt(row, column), neutralizeFormulas)
    }
    length += line.length + 2
    if (length > MAX_CSV_EXPORT_CHARS) return 'too-large'
    parts.push(line, '\r\n')
  }
  return parts.join('')
}

/// Serializes a sheet's values. Callers gate on preloadComplete first.
export function serializeSheetCsv(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState | null,
  neutralizeFormulas = false,
): string | 'too-large' {
  const sheet = worksheet.getSheet()
  const sheetId = worksheet.getSheetId()
  const workbook = runtime.univerAPI.getActiveWorkbook()!.getWorkbook()
  const read = shownTextReader(runtime, sheet, workbook, {
    date1904: state?.file.date1904,
    digits: 'all',
  })
  const rows = sheet.getCellMatrix().getMatrix() as Rows
  const textAt = (row: number, column: number): string => {
    const cell = rows[row]?.[column] as Nullable<ICellData>
    if (!cell) return ''
    // Where the engine has no result, the file's own is shown.
    const instead =
      state && typeof cell.v === 'string' && cell.v.startsWith('#') && (cell.f ?? cell.si)
        ? cachedFallbackValue(state, sheetId, row, column, cell.v, cell.f)
        : undefined
    const text = read(instead === undefined ? cell : { ...cell, v: instead, t: null }, column) ?? ''
    // The text of a cell with several formats ends with a line break of its own.
    return cell.p ? text.replace(/\r\n$/, '') : text
  }
  return csvOf(
    Math.max(worksheet.getLastRow(), 0) + 1,
    Math.max(worksheet.getLastColumn(), 0) + 1,
    textAt,
    neutralizeFormulas,
  )
}

/// The active worksheet and the live sheet count — shared by the menu export
/// and the save flows.
export function activeCsvSheet(
  runtime: UniverRuntime | null,
): { sheet: UniverWorksheet; sheetCount: number } | null {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const sheet = workbook?.getActiveSheet()
  if (!workbook || !sheet) return null
  return { sheet, sheetCount: workbook.getSheets().length }
}

/// A worksheet by id (the active one when omitted) — the AI create_document
/// path's analog of activeCsvSheet.
export function csvSheetById(
  runtime: UniverRuntime | null,
  sheetId?: string,
): UniverWorksheet | null {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet =
    sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
  return worksheet ?? null
}

export function sheetHasFormulas(sheet: UniverWorksheet, state: LazyWorkbookState | null): boolean {
  // The formulas of a large file are not in its cells.
  if ((state?.live?.runs.get(sheet.getSheetId())?.size ?? 0) > 0) return true
  let found = false
  sheet
    .getSheet()
    .getCellMatrix()
    .forValue((_row, _column, cell) => {
      if (!cell?.f && !cell?.si) return undefined
      found = true
      return false
    })
  return found
}

/** Export ▸ CSV. `neutralizeFormulas` rides the command path only (the
    preference); a CSV Save As passes nothing — the plain save keeps every
    cell's bytes (see save-actions). */
export async function handleExportCsv(
  ctx: CsvExportContext,
  targetPath?: string,
  opts?: { neutralizeFormulas?: boolean },
): Promise<void> {
  const runtime = ctx.univerRef.current
  if (!runtime || !activeCsvSheet(runtime)) return
  const state = ctx.lazyWorkbookRef.current
  try {
    const isWhole = await isLoadedWhole(runtime, ctx.lazyWorkbookRef, ctx.setMessage, () =>
      ctx.setMessage(t('appCsvExportNeedsFullLoad')),
    )
    if (ctx.lazyWorkbookRef.current !== state) return
    if (!isWhole) {
      ctx.setMessage(t('appCsvExportTooLarge'))
      return
    }
    await settleFormulas(runtime, state?.live)
    // The formula pass awaited: take the sheet again, it may have changed meanwhile.
    const active = activeCsvSheet(runtime)
    if (!active || ctx.lazyWorkbookRef.current !== state) return
    const { sheet, sheetCount } = active
    const content = serializeSheetCsv(runtime, sheet, state, opts?.neutralizeFormulas ?? false)
    if (content === 'too-large') {
      ctx.setMessage(t('appCsvExportTooLarge'))
      return
    }
    const baseName = (state?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')
    const result = await window.desktopApi.exportCsv({
      fileName: `${baseName}.csv`,
      content,
      hasFormulas: sheetHasFormulas(sheet, state),
      ...(sheetCount > 1 ? { activeSheetName: sheet.getSheetName() } : {}),
      ...(targetPath === undefined ? {} : { targetPath }),
    })
    if (result.canceled) {
      if (result.saveAsXlsxInstead) ctx.requestSaveAs()
      else ctx.setMessage(t('appCsvExportCanceled'))
      return
    }
    // Toast like the regular save paths: the status bar alone is easy to
    // miss, and a CSV Save As keeps the window on the source workbook — with
    // no prominent confirmation the export reads as "nothing was saved".
    const exported =
      sheetCount > 1
        ? t('appCsvExportedActiveOnly', { name: sheet.getSheetName(), path: result.path })
        : t('appCsvExported', { path: result.path })
    ctx.setMessage(exported)
    showToast(exported)
  } catch (error: unknown) {
    const failed = error instanceof Error ? error.message : t('appCsvExportFailed')
    ctx.setMessage(failed)
    showToast(failed, 'error')
  }
}
