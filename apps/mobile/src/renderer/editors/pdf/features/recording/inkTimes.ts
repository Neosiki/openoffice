/** Handwriting and the recording it was written during, while that is listened to. */

export interface RecordedInk {
  /** Which recording, and when in it the stroke was begun (ms) */
  readonly recorded?: { readonly id: string; readonly ms: number }
}

/** People write down what they have just heard, so listening begins a little before the stroke. */
const HEARD_BEFORE_MS = 2_000

/** Not written yet at this time of the recording: shown faintly. */
export const isLater = ({ recorded }: RecordedInk, id: string, atMs: number): boolean =>
  recorded !== undefined && recorded.id === id && recorded.ms > atMs

/** Where to listen from when a stroke is tapped; null: it was not written during a recording. */
export const listenFrom = ({ recorded }: RecordedInk): { id: string; ms: number } | null =>
  recorded ? { id: recorded.id, ms: Math.max(0, recorded.ms - HEARD_BEFORE_MS) } : null

/**
 * When the look of a page changes next, so that it is painted then and not with every tick of the
 * player. Null: no stroke of the recording is left on it.
 */
export function nextStrokeMs(ink: readonly RecordedInk[], id: string, atMs: number): number | null {
  let next: number | null = null
  for (const { recorded } of ink) {
    if (!recorded || recorded.id !== id || recorded.ms <= atMs) continue
    if (next === null || recorded.ms < next) next = recorded.ms
  }
  return next
}

/**
 * The page of the stroke that was begun last at this time, to follow the recording from page to
 * page. Null before the first one.
 */
export function pageWritten(
  ink: readonly (RecordedInk & { readonly pageIndex: number })[],
  id: string,
  atMs: number,
): number | null {
  let last: { ms: number; pageIndex: number } | null = null
  for (const { recorded, pageIndex } of ink) {
    if (!recorded || recorded.id !== id || recorded.ms > atMs) continue
    if (last === null || recorded.ms >= last.ms) last = { ms: recorded.ms, pageIndex }
  }
  return last?.pageIndex ?? null
}
