/** Page order changes of a scan bundle; the same rules as the PDF page organizer. */

/** Moves the pages together, in their order, into a gap of `ids`; null when nothing changes. */
export function movePagesTo(
  ids: readonly string[],
  moving: ReadonlySet<string>,
  gap: number,
): string[] | null {
  const rest = (part: readonly string[]) => part.filter((id) => !moving.has(id))
  const next = [
    ...rest(ids.slice(0, gap)),
    ...ids.filter((id) => moving.has(id)),
    ...rest(ids.slice(gap)),
  ]
  return next.every((id, i) => id === ids[i]) ? null : next
}

/** One place earlier or later. Pages with others between them come together first. */
export function movePagesBy(
  ids: readonly string[],
  moving: ReadonlySet<string>,
  step: -1 | 1,
): string[] | null {
  const at = ids.flatMap((id, i) => (moving.has(id) ? [i] : []))
  if (at.length === 0) return null
  const gap = step < 0 ? Math.max(0, at[0]! - 1) : at[at.length - 1]! + 2
  return movePagesTo(ids, moving, gap)
}
