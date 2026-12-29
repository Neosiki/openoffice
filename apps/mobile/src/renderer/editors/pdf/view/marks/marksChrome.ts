// What the editor lends the lists of contents and bookmarks (edit/usePdfMarks.tsx).
import type { SavedBookmark } from '../../../../../../../pdf/src/main/bookmarks'
import type { OutlineEntryInput } from '../../../../../../../pdf/src/shared/ipc'
import type { PageBookmark } from '../bookmarks'

export interface PdfMarksEditing {
  /** Puts a bookmark on the page, or takes away the ones it has. */
  toggle(pageIndex: number, title: string): void
  rename(mark: PageBookmark, title: string): void
  remove(mark: PageBookmark): void
  /** The whole contents anew, one step to undo. */
  setContents(contents: OutlineEntryInput[]): void
  /** Says why something cannot be done. */
  refuse(message: string): void
}

export interface PdfMarksChrome {
  /** The bookmarks as they are now, those of the file once it was read. */
  readonly bookmarks: readonly PageBookmark[]
  /** What the file holds; null while that is not known. */
  readonly saved: readonly SavedBookmark[] | null
  readonly state: 'unread' | 'reading' | 'read' | 'failed'
  /** Reads the file's bookmarks, which takes seconds for a large one. */
  readonly want: () => void
  /** The contents written anew and not saved yet. */
  readonly contents: readonly OutlineEntryInput[] | null
  /** Left out for a document that cannot be changed. */
  readonly editing?: PdfMarksEditing
}
