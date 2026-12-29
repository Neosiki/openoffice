/// One pass over the rows and cells of a worksheet, by offsets into its XML:
/// a sheet of half a million rows is one string of a hundred megabytes, and
/// cutting every row and cell out of it costs more than the change itself.

export interface RowSpan {
  /// 0-based.
  readonly row: number
  /// Where the row's start tag begins and ends.
  readonly open: number
  readonly openEnd: number
  /// Where the row's cells end: before `</row>`, or `openEnd` for `<row/>`.
  readonly cellsEnd: number
  readonly end: number
}

/// The content of `<sheetData>`, or null when the sheet has none.
export function sheetDataSpan(xml: string): { start: number; end: number } | null {
  const open = /<sheetData\b[^>]*>/.exec(xml)
  if (!open || open[0].endsWith('/>')) return null
  const start = open.index + open[0].length
  const end = xml.lastIndexOf('</sheetData>')
  return end < start ? null : { start, end }
}

/// The rows between two offsets, in document order. Rows and cells must carry
/// their address (`inferWorksheetAddresses`); a row that has none is NaN.
export function* rowSpans(xml: string, start: number, end: number): Generator<RowSpan> {
  const pattern = /<row\b[^>]*>/g
  pattern.lastIndex = start
  for (let match = pattern.exec(xml); match !== null; match = pattern.exec(xml)) {
    const open = match.index
    if (open >= end) return
    const openEnd = open + match[0].length
    const row = Number(/\sr="([0-9]+)"/.exec(match[0])?.[1]) - 1
    if (xml.charCodeAt(openEnd - 2) === 47 /* / */) {
      yield { row, open, openEnd, cellsEnd: openEnd, end: openEnd }
      continue
    }
    const cellsEnd = xml.indexOf('</row>', openEnd)
    if (cellsEnd === -1) return
    pattern.lastIndex = cellsEnd
    yield { row, open, openEnd, cellsEnd, end: cellsEnd + '</row>'.length }
  }
}

/// The next cell of a row at or after `at`; null when the row has no more.
export function nextCell(
  xml: string,
  at: number,
  end: number,
): { column: number; open: number; openEnd: number } | null {
  let open = xml.indexOf('<c', at)
  while (open !== -1 && open < end && !/[\s/>]/.test(xml.charAt(open + 2))) {
    open = xml.indexOf('<c', open + 2)
  }
  if (open === -1 || open >= end) return null
  const openEnd = xml.indexOf('>', open) + 1
  // Most writers put the address first; it is read without cutting it out.
  let from = open + 6
  if (!xml.startsWith('r="', open + 3)) {
    const address = /\sr="/.exec(xml.slice(open, openEnd))
    if (!address) return { column: -1, open, openEnd }
    from = open + address.index + 4
  }
  let column = 0
  for (let code = xml.charCodeAt(from); code >= 65 && code <= 90; code = xml.charCodeAt(from)) {
    column = column * 26 + code - 64
    from += 1
  }
  return { column: column - 1, open, openEnd }
}

/// Where the cell whose start tag ends at `openEnd` ends.
export function cellEnd(xml: string, openEnd: number): number {
  if (xml.charCodeAt(openEnd - 2) === 47 /* / */) return openEnd
  return xml.indexOf('</c>', openEnd) + '</c>'.length
}

/// Which of the ranges run over a row, in their order. Rows are asked for from
/// the top down.
export function rangesOverRows<T extends { readonly startRow: number; readonly endRow: number }>(
  ranges: readonly T[],
): (row: number) => readonly T[] {
  const byStart = ranges
    .map((range, order) => ({ range, order }))
    .sort((a, b) => a.range.startRow - b.range.startRow)
  let next = 0
  let over: typeof byStart = []
  let result: readonly T[] = []
  /// No range ends above this row or begins up to it.
  let same = -1
  return (row) => {
    if (row <= same) return result
    over = over.filter(({ range }) => range.endRow >= row)
    while (next < byStart.length && byStart[next]!.range.startRow <= row) {
      if (byStart[next]!.range.endRow >= row) over.push(byStart[next]!)
      next += 1
    }
    over.sort((a, b) => a.order - b.order)
    result = over.map(({ range }) => range)
    same = (byStart[next]?.range.startRow ?? Infinity) - 1
    for (const range of result) same = Math.min(same, range.endRow)
    return result
  }
}
