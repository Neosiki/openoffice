import type { IWorkbookData } from '@univerjs/core'

/// The workbook's own data, to be read and never changed. The facade's
/// `getSnapshot` copies every cell of every sheet: close to a second and
/// hundreds of MB for a large workbook, each time somebody asks.
export function workbookData(workbook: {
  getWorkbook(): { getSnapshot(): IWorkbookData }
}): Readonly<IWorkbookData> {
  return workbook.getWorkbook().getSnapshot()
}
