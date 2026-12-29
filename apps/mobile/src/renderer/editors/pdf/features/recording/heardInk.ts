// The strokes on screen while a recording is listened to: which of them this layer draws in place
// of the page, how they look at a time of the recording, and when that changes. No React.
import { pdfjsAnnotId } from '../../../../../../../pdf/src/renderer/hidden-annots'
import type { Player } from '../../../../../../../voice/src/renderer/player/player'
import type { InkStrokeItem } from '../ink/layer'
import { isLater, nextStrokeMs } from './inkTimes'

/** What was not written yet, beside what was. */
const FAINT = 0.25

const faints = new WeakMap<InkStrokeItem, InkStrokeItem>()
function faint(item: InkStrokeItem): InkStrokeItem {
  let look = faints.get(item)
  if (!look) faints.set(item, (look = { ...item, opacity: (item.opacity ?? 1) * FAINT }))
  return look
}

export interface ListenedPages {
  /** By page: every stroke drawn here, those of the recording and what shares an annotation with them */
  readonly pages: ReadonlyMap<number, readonly InkStrokeItem[]>
  /** Annotations the page itself leaves out meanwhile */
  readonly hiddenAnnotIds: ReadonlyMap<number, readonly string[]>
  /** Unsaved or moved strokes that the drawing layer leaves out */
  readonly keys: ReadonlySet<string>
  /** Those of the recording, on all pages */
  readonly timed: readonly InkStrokeItem[]
}

const ownerOf = (item: InkStrokeItem): string => item.key.slice(0, item.key.lastIndexOf('/'))

export function listenedPages(items: readonly InkStrokeItem[], id: string): ListenedPages {
  const timed = items.filter(({ recorded }) => recorded?.id === id)
  // an annotation is on the page or it is not, with all of its strokes
  const owners = new Set(timed.map(ownerOf))
  const pages = new Map<number, InkStrokeItem[]>()
  const hidden = new Map<number, Set<string>>()
  const keys = new Set<string>()
  for (const item of items) {
    if (!owners.has(ownerOf(item))) continue
    const { pageIndex } = item
    pages.set(pageIndex, [...(pages.get(pageIndex) ?? []), item])
    if (item.painter !== 'page') keys.add(item.key)
    else if (item.saved) {
      const ids = hidden.get(pageIndex) ?? new Set()
      hidden.set(pageIndex, ids.add(pdfjsAnnotId(item.saved.objNum)))
    }
  }
  return {
    pages,
    hiddenAnnotIds: new Map([...hidden].map(([page, ids]) => [page, [...ids].sort()])),
    keys,
    timed,
  }
}

/** Unsaved strokes that are drawn as listened to, by the services of the document. */
const listenedKeys = new WeakMap<object, ReadonlySet<string>>()
/** What the drawing layer paints: without the strokes that the listening shows in its own way. */
export function withoutListened(
  services: object,
  items: readonly InkStrokeItem[],
): readonly InkStrokeItem[] {
  const keys = listenedKeys.get(services)
  return keys && keys.size > 0 ? items.filter(({ key }) => !keys.has(key)) : items
}

/** Null, or none: all is drawn by the drawing layer again. Whether anything changed. */
export function holdListened(services: object, keys: ReadonlySet<string> | null): boolean {
  if (!keys || keys.size === 0) return listenedKeys.delete(services)
  listenedKeys.set(services, keys)
  return true
}

export interface ShownInk {
  readonly items: readonly InkStrokeItem[]
  readonly id: string
  readonly atMs: number
  /** In painting order */
  readonly list: readonly InkStrokeItem[]
}

/**
 * What a page shows at this time. As the recording goes on, a stroke that is written now is added
 * over its faint self, so that the canvas paints that one only. A marker lets through what lies
 * under it, and going back takes strokes away: then all is painted anew.
 */
export function shownInk(
  before: ShownInk | null,
  items: readonly InkStrokeItem[],
  id: string,
  atMs: number,
): ShownInk {
  if (before && before.items === items && before.id === id && before.atMs <= atMs) {
    const written = items.filter(
      (item) => isLater(item, id, before.atMs) && !isLater(item, id, atMs),
    )
    if (written.length === 0) return { ...before, atMs }
    if (!written.some(({ opacity }) => opacity !== undefined)) {
      written.sort((a, b) => a.recorded!.ms - b.recorded!.ms)
      return { items, id, atMs, list: [...before.list, ...written] }
    }
  }
  return { items, id, atMs, list: items.map((i) => (isLater(i, id, atMs) ? faint(i) : i)) }
}

/** The time of the player at the strokes only: told when one is written, and when it goes back. */
export interface StrokeTimes {
  readonly subscribe: (listener: () => void) => () => void
  readonly getMs: () => number
  stop(): void
}

export function strokeTimes(
  player: Player,
  timed: readonly InkStrokeItem[],
  id: string,
): StrokeTimes {
  const listeners = new Set<() => void>()
  let atMs = player.nowMs
  let next = nextStrokeMs(timed, id, atMs)
  const stop = player.onMove((now) => {
    if (now >= atMs && (next === null || now < next)) return
    atMs = now
    next = nextStrokeMs(timed, id, now)
    for (const listener of [...listeners]) listener()
  })
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getMs: () => atMs,
    stop,
  }
}
