import {
  ObjectMatrix,
  Styles,
  type ICellData,
  type IStyleData,
  type Nullable,
} from '@univerjs/core'

import type { UniverRuntime, UniverWorksheet } from '../src/renderer/univer-state'

export interface CsvSheetOptions {
  readonly id?: string
  readonly name?: string
}

/** A worksheet of cells, or of plain texts, as the CSV writer reads one. */
export function csvSheet(
  rows: readonly (readonly (string | ICellData | null)[])[],
  { id = 's1', name = 'Sheet1' }: CsvSheetOptions = {},
): UniverWorksheet {
  const matrix = new ObjectMatrix<Nullable<ICellData>>()
  rows.forEach((cells, row) =>
    cells.forEach((cell, column) => {
      if (cell !== null) matrix.setValue(row, column, typeof cell === 'string' ? { v: cell } : cell)
    }),
  )
  const sheet = { getCellMatrix: () => matrix, getColumnStyle: () => undefined }
  return {
    getLastRow: () => rows.length - 1,
    getLastColumn: () => Math.max(...rows.map((row) => row.length)) - 1,
    getSheetId: () => id,
    getSheetName: () => name,
    getSheet: () => sheet,
  } as unknown as UniverWorksheet
}

/** A running workbook of these sheets; cells name their styles by the keys of `styles`. */
export function csvRuntime(
  sheets: readonly UniverWorksheet[],
  styles: Readonly<Record<string, IStyleData>> = {},
): UniverRuntime {
  const known = new Styles(styles)
  const workbook = {
    getActiveSheet: () => sheets[0],
    getSheetBySheetId: (id: string) => sheets.find((sheet) => sheet.getSheetId() === id) ?? null,
    getSheets: () => sheets,
    getWorkbook: () => ({ getStyles: () => known }),
  }
  return {
    univer: { __getInjector: () => ({ get: () => ({ locale: 'ko' }) }) },
    univerAPI: { getActiveWorkbook: () => workbook },
  } as unknown as UniverRuntime
}
