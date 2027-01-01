/** Sort order behind the home tables' modified-date column header. */
export type ModifiedSortOrder = 'recent' | 'oldest'

/**
 * Order rows by last-modified time: 'recent' is newest first, 'oldest' is
 * oldest first. Rows whose path could not be stat-ed (`missing`) stay at the
 * end in both directions. Ties keep their incoming order (Array#sort is stable).
 * Without an order (none picked yet) the rows stay as they came.
 */
export function sortByModified<T extends { mtimeMs: number; missing?: boolean }>(
  entries: readonly T[],
  order: ModifiedSortOrder | null,
): T[] {
  if (order === null) return [...entries]
  const direction = order === 'oldest' ? 1 : -1
  return [...entries].sort((a, b) => {
    if (!!a.missing !== !!b.missing) return a.missing ? 1 : -1
    return (a.mtimeMs - b.mtimeMs) * direction
  })
}
