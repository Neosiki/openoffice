/// Remove Duplicates over a value matrix: keeps the first
/// occurrence of each row, compares text case-insensitively, and leaves an
/// optional header row in place.

export type DedupeValue = string | number | boolean | null

/// Two rows are the same when their keys are.
function rowKey(row: readonly DedupeValue[]): string {
  return JSON.stringify(
    row.map((value) => (typeof value === 'string' ? value.toLowerCase() : value)),
  )
}

/// The rows that stay and those that repeat one, by their place in `count` rows
/// from the top; the first is always kept when it is a header.
export function splitDuplicates(
  count: number,
  rowAt: (at: number) => readonly DedupeValue[],
  hasHeader: boolean,
): { kept: number[]; repeated: number[] } {
  const kept: number[] = []
  const repeated: number[] = []
  const seen = new Set<string>()
  for (let at = 0; at < count; at += 1) {
    if (hasHeader && at === 0) {
      kept.push(at)
      continue
    }
    const key = rowKey(rowAt(at))
    if (seen.has(key)) repeated.push(at)
    else {
      seen.add(key)
      kept.push(at)
    }
  }
  return { kept, repeated }
}

export function dedupeRows(
  rows: ReadonlyArray<ReadonlyArray<DedupeValue>>,
  hasHeader: boolean,
): { rows: DedupeValue[][]; removed: number } {
  const { kept, repeated } = splitDuplicates(rows.length, (at) => rows[at]!, hasHeader)
  return { rows: kept.map((at) => [...rows[at]!]), removed: repeated.length }
}
