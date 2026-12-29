// The tape of an open document for whatever shows or says its text without the pages: the strips of
// each page, laid just now or in the file, and which of them are lifted. The same ones, with the
// same state, as on the pages (tools/tape.tsx).
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { PdfEditSession } from '../../../edit/editSession'
import { findsOwnKey, lookInPacked } from '../../../edit/studyParts'
import { useMayNameMore, useNamesOwnKey } from '../../../edit/useOwnNames'
import type { PdfOpenedDocument } from '../../../view'
import { pageInkStrokes, savedInkStoreFor, type InkStrokeItem } from '../layer'
import { liftedTapeOf, useLiftedTape } from './liftedTape'
import { savedTapesOf } from './savedTapes'
import { toggleTape, type LiftedTape } from './tapeModel'

export interface TapeCover {
  /** By original page index; only pages that have some. */
  readonly strips: ReadonlyMap<number, readonly InkStrokeItem[]>
  readonly lifted: LiftedTape
  readonly toggle: (key: string) => void
  /** PDF.js ids of the strips in the file: a picture of the page is drawn without them. */
  readonly inFile: ReadonlyMap<number, readonly string[]>
  /** The file has tape, or may have it, and is still being read: what is under it is not known yet. */
  readonly unread: boolean
  /** Resolves once it is known, and what is on the screen was told. */
  readonly whenRead: () => Promise<void>
}

/** The page shows first; then a file with packed parts is looked through for tape. */
const LOOK_DELAY_MS = 300

/** Null while the document has no tape at all. */
export function useTapeCover(
  { services, store: editStore }: Pick<PdfEditSession, 'services' | 'store'>,
  model: PdfOpenedDocument,
): TapeCover | null {
  const edits = useSyncExternalStore(editStore.subscribe, editStore.getSnapshot)
  const saved = savedInkStoreFor(model, services.engine)
  const version = useSyncExternalStore(saved.subscribe, saved.version, saved.version)
  const lifted = useLiftedTape(services)
  const named = useNamesOwnKey(model, 'tape')
  const mayBeNamed = useMayNameMore(model)
  const unread = model.pages.length > 0 && saved.get(0) === undefined && (named || mayBeNamed)
  useEffect(() => {
    if (!unread) return
    if (named) return saved.request([0])
    const timer = setTimeout(() => void lookInPacked(model), LOOK_DELAY_MS)
    return () => clearTimeout(timer)
  }, [unread, named, saved, model])

  const { byPage, hidden } = savedTapesOf(saved, model.pages.length)
  const { drawings, deleted, annotDeletes, annotMoves } = edits
  const strips = useMemo(() => {
    const pages = new Set(byPage.keys())
    for (const { input } of drawings) if (input.kind === 'tape') pages.add(input.pageIndex)
    const all = new Map<number, readonly InkStrokeItem[]>()
    for (const pageIndex of pages) {
      if (deleted.has(pageIndex)) continue
      const here = pageInkStrokes({
        pageIndex,
        drawings,
        saved: saved.get(pageIndex),
        annotDeletes,
        annotMoves,
      }).filter((item) => item.kind === 'tape')
      if (here.length > 0) all.set(pageIndex, here)
    }
    return all
    // `version` names the saved pages read so far
  }, [byPage, drawings, deleted, annotDeletes, annotMoves, saved, version])
  const toggle = useCallback(
    (key: string) => {
      const store = liftedTapeOf(services)
      store.set(toggleTape(store.get(), key))
    },
    [services],
  )
  const whenRead = useCallback(async () => {
    if (await findsOwnKey(model, 'tape')) {
      await new Promise<void>((resolve) => {
        if (saved.get(0) !== undefined) return resolve()
        const unsubscribe = saved.subscribe(() => {
          unsubscribe()
          resolve()
        })
        saved.request([0])
      })
    }
    // the screen hears of it in the same turn
    await new Promise((resolve) => setTimeout(resolve, 0))
  }, [model, saved])
  return useMemo(
    () =>
      strips.size > 0 || hidden.size > 0 || unread
        ? { strips, lifted, toggle, inFile: hidden, unread, whenRead }
        : null,
    [strips, lifted, toggle, hidden, unread, whenRead],
  )
}
