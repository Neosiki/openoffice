// The bookmarks on pages and the table of contents of the open file, with the unsaved changes on
// top: what the lists (view/marks) show and change, and the ribbon on a page that has a bookmark.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { SavedBookmark } from '../../../../../../pdf/src/main/bookmarks'
import type { PdfOpenedDocument, PdfWorkspaceChrome, PdfWorkspaceContext } from '../view'
import { iconPx } from '../../../ds'
import { bookmarksNow, renameBookmarkOp, toggleBookmarkOps } from '../view/bookmarks'
import { IconPdfBookmark } from '../view/icons'
import type { PdfMarksChrome } from '../view/marks/marksChrome'
import type { PdfEditSession } from './editSession'
import { findsOwnKey, savedStudyParts } from './studyParts'
import type { Op } from './types'

/** The page shows first; then a file that names bookmarks is read. */
const LOOK_DELAY_MS = 300

interface SavedMarks {
  readonly state: PdfMarksChrome['state']
  readonly saved: readonly SavedBookmark[] | null
}

interface MarksReader {
  get(): SavedMarks
  subscribe(listener: () => void): () => void
  /** The file's bookmarks; null when they could not be read. */
  read(): Promise<readonly SavedBookmark[] | null>
}

const readers = new WeakMap<PdfOpenedDocument, MarksReader>()

/** One for each document model: a save numbers the bookmarks anew. */
function readerFor(model: PdfOpenedDocument, session: PdfEditSession): MarksReader {
  const known = readers.get(model)
  if (known) return known
  let now: SavedMarks = { state: 'unread', saved: null }
  let running: Promise<readonly SavedBookmark[] | null> | null = null
  const listeners = new Set<() => void>()
  const become = (next: SavedMarks) => {
    now = next
    for (const listener of [...listeners]) listener()
  }
  const reader: MarksReader = {
    get: () => now,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read() {
      if (running) return running
      become({ state: 'reading', saved: null })
      running = savedStudyParts(model, session.services.engine).then(
        ({ bookmarks }) => {
          become({ state: 'read', saved: bookmarks })
          return bookmarks
        },
        () => {
          // asked again the next time
          running = null
          become({ state: 'failed', saved: null })
          return null
        },
      )
      return running
    },
  }
  readers.set(model, reader)
  return reader
}

const NO_MARKS: readonly SavedBookmark[] = []

export function usePdfMarks(session: PdfEditSession, ctx: PdfWorkspaceContext): PdfWorkspaceChrome {
  const { model, canEdit, t } = ctx
  const { services, store } = session
  const reader = readerFor(model, session)
  const { state, saved } = useSyncExternalStore(reader.subscribe, reader.get)
  const edits = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const { bookmarks: pending, outline = null } = edits

  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      void findsOwnKey(model, 'bookmark').then((found) => {
        if (found && live) void reader.read()
      })
    }, LOOK_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [model, reader])

  const want = useCallback(() => {
    if (reader.get().state !== 'read') void reader.read()
  }, [reader])

  const bookmarks = useMemo(
    () => bookmarksNow({ bookmarks: pending }, saved ?? NO_MARKS),
    [pending, saved],
  )

  const editing = useMemo(() => {
    if (!canEdit) return undefined
    const now = (known: readonly SavedBookmark[]) => bookmarksNow(services.getEdits(), known)
    const run = (ops: Op[]) => void services.dispatch(ops)
    return {
      toggle(pageIndex: number, title: string) {
        const known = reader.get().saved
        run(toggleBookmarkOps(now(known ?? NO_MARKS), pageIndex, title))
        if (known) return
        // the ribbon shows at once; a file another app packed can turn out to have one there
        const added = now(NO_MARKS).filter((b) => b.pageIndex === pageIndex)
        void reader.read().then((read) => {
          if (!read || added.length === 0 || services.getModel() !== model) return
          const here = now(read).filter((b) => b.pageIndex === pageIndex)
          // it had one: the press took that away
          if (here.length > added.length) run(toggleBookmarkOps(here, pageIndex, title))
        })
      },
      rename: (mark, title) => run([renameBookmarkOp(mark, title)]),
      remove: (mark) => run([{ op: 'removeBookmark', ...mark.ref }]),
      refuse: (message) => services.showToast({ message, tone: 'error' }),
      setContents(contents) {
        void reader.read().then((read) => {
          if (services.getModel() !== model) return
          if (!read) {
            // written without them, the bookmarks would be gone from the file
            services.showToast({ message: t('pdfMarksReadFailed'), tone: 'error' })
            return
          }
          services.setRequestExtras({ savedBookmarks: read })
          run([{ op: 'setOutline', outline: contents }])
        })
      },
    } satisfies PdfMarksChrome['editing']
  }, [canEdit, services, reader, model, t])

  const marked = useMemo(() => new Set(bookmarks.map((b) => b.pageIndex)), [bookmarks])
  const ribbon = t('pdfMarksBookmarks')
  return {
    marks: { bookmarks, saved, state, want, contents: outline, editing },
    renderPageOverlay:
      marked.size === 0
        ? undefined
        : ({ pageIndex }) =>
            marked.has(pageIndex) && (
              <span
                className="m-pdf-ribbon"
                role="img"
                aria-label={ribbon}
                data-testid="pdf-ribbon"
              >
                <IconPdfBookmark filled size={iconPx('xl')} />
              </span>
            ),
  }
}
