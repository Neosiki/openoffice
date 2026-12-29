// The bookmarks a person put on pages, as they are now: the file's with the unsaved changes on
// top. They live in the file's outline, marked as ours (apps/pdf/src/main/bookmarks.ts), so
// other viewers list them too; the table of contents here leaves them out (`contentsWithout`).
import type { SavedBookmark } from '../../../../../../pdf/src/main/bookmarks'
import type { EditSnapshot } from '../../../../../../pdf/src/renderer/edit-state'
import type { Op } from '../../../../../../pdf/src/renderer/edit-ops'

export interface PageBookmark {
  readonly key: string
  readonly title: string
  /** 0-based original page index; null when its page is gone. */
  readonly pageIndex: number | null
  readonly top: number | null
  /** What the edit ops call it. */
  readonly ref:
    { readonly id: string } | { readonly saved: { readonly index: number; readonly title: string } }
}

/** The file's bookmarks in their order, then the new ones. */
export function bookmarksNow(
  edits: Pick<EditSnapshot, 'bookmarks'>,
  saved: readonly SavedBookmark[],
): PageBookmark[] {
  const { added = [], removed = [], renamed = [] } = edits.bookmarks ?? {}
  const gone = new Set(removed.map((b) => b.index))
  const names = new Map(renamed.map((b) => [b.index, b.to]))
  return [
    ...saved
      .filter((b) => !gone.has(b.index))
      .map(({ index, title, pageIndex, top }): PageBookmark => ({
        key: `s${index}`,
        title: names.get(index) ?? title,
        pageIndex,
        top,
        ref: { saved: { index, title } },
      })),
    ...added.map(({ id, title, pageIndex, top = null }): PageBookmark => ({
      key: id,
      title,
      pageIndex,
      top,
      ref: { id },
    })),
  ]
}

/** The ribbon of a page: puts a bookmark on it, or takes away the ones it has. */
export function toggleBookmarkOps(
  marks: readonly PageBookmark[],
  pageIndex: number,
  title: string,
): Op[] {
  const here = marks.filter((b) => b.pageIndex === pageIndex)
  return here.length > 0
    ? here.map((b): Op => ({ op: 'removeBookmark', ...b.ref }))
    : [{ op: 'addBookmark', title, pageIndex }]
}

export const renameBookmarkOp = (mark: PageBookmark, title: string): Op => ({
  op: 'renameBookmark',
  ...mark.ref,
  title,
})

/** An outline entry as PDF.js reads it, as far as this needs it. */
interface Entry<T> {
  readonly title: string
  readonly items: readonly T[]
}

/**
 * The table of contents without the bookmarks. PDF.js does not tell which entries are ours, so
 * they are found by where they stand (`path`, a child number for each level) and by their title;
 * one that is not there under that title is left in.
 */
export function contentsWithout<T extends Entry<T>>(
  contents: readonly T[],
  marks: readonly Pick<SavedBookmark, 'path' | 'title'>[],
): T[] {
  const drop = (
    items: readonly T[],
    above: readonly Pick<SavedBookmark, 'path' | 'title'>[],
    depth: number,
  ): T[] =>
    items.flatMap((item, i) => {
      const inside = above.filter((m) => m.path[depth] === i)
      if (inside.some((m) => m.path.length === depth + 1 && m.title === item.title)) return []
      return inside.length > 0 ? [{ ...item, items: drop(item.items, inside, depth + 1) }] : [item]
    })
  return drop(contents, marks, 0)
}
