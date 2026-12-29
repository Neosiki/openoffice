import type { ICellData } from '@univerjs/core'

/** Excel's rule: an entry is any value (including ""), rich text, or a formula */
export function excelCellHasValue(cell: ICellData | null | undefined): boolean {
  if (cell == null) return false
  if (cell.v !== undefined && cell.v !== null) return true
  if (cell.p !== undefined && cell.p !== null) return true
  const f = (cell as { f?: unknown }).f
  const si = (cell as { si?: unknown }).si
  return (typeof f === 'string' && f.length > 0) || (typeof si === 'string' && si.length > 0)
}
