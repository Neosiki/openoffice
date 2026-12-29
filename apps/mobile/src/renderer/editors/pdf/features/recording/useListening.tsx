// Joins listening to the PDF Workspace while the document is looked at: the entry in [⋯], the list
// when there are several recordings, the bar, and the strokes that come as they were written. The
// Workspace renders when something is opened or closed, never with the time of the player.
import './listening.css'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { initInkEngine, isInkEngineReady } from '@genoffice/ink-engine'
import type { RecordingInfo } from '../../../../../../../pdf/src/shared/ipc'
import { IconVoiceMic } from '../../../../components/icons/voice'
import { iconPx } from '../../../../ds'
import { useBackLayer } from '../../../../shell/backStack'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import { hasVoiceNotes } from '../../../voice/released'
import type { PdfEditSession } from '../../edit/editSession'
import { findsOwnKey, savedStudyParts } from '../../edit/studyParts'
import type { PdfPageOverlayContext, PdfWorkspaceChrome, PdfWorkspaceContext } from '../../view'
import { usePdfLook } from '../../view/look/lookPrefs'
import { pageInkStrokes, savedInkStoreFor, type InkStrokeItem } from '../ink/layer'
import { listenFrom, pageWritten } from './inkTimes'
import { ListenBar } from './ListenBar'
import { holdListened, listenedPages, strokeTimes, type ListenedPages } from './heardInk'
import { ListenedInk } from './ListenedInk'
import type { DocumentListening } from './listening'
import { recordingsNow } from './recordings'
import { RecordingsSheet } from './RecordingsSheet'

/** Looking through a large file takes a moment, which the first page has first. */
const LOOK_DELAY_MS = 400
/** The strokes stay until the page has drawn them itself again. */
const LINGER_MS = 1_500
/** The page that comes on screen this soon after the bar went to one is no choice of the person. */
const OWN_MOVE_MS = 600

const never = () => () => {}
const noView = () => null
const NO_ANNOTS: ReadonlyMap<number, readonly string[]> = new Map()
const NO_ITEMS: readonly InkStrokeItem[] = []
const NOTHING: readonly RecordingInfo[] = []

export interface ListeningHook {
  readonly chrome: PdfWorkspaceChrome
  /**
   * While a recording is listened to: the annotations that are drawn here, and that the pages leave
   * out. A pen taps strokes like a finger meanwhile, and does not begin to write.
   */
  readonly listened: ReadonlyMap<number, readonly string[]> | null
}

/** The recordings in the file; null until they are known. Most files have none, and are not read. */
function useSavedRecordings(session: PdfEditSession, { model }: PdfWorkspaceContext) {
  const [read, setRead] = useState<{
    model: unknown
    named: boolean
    recordings: readonly RecordingInfo[] | null
  } | null>(null)
  useEffect(() => {
    if (!hasVoiceNotes) return
    let live = true
    const look = async () => {
      const named = await findsOwnKey(model, 'recordings')
      if (!live) return
      setRead({ model, named, recordings: named ? null : NOTHING })
      if (!named) return
      const { recordings } = await savedStudyParts(model, session.services.engine)
      if (live) setRead({ model, named, recordings })
    }
    const timer = setTimeout(() => void look().catch(() => {}), LOOK_DELAY_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [model, session])
  return read?.model === model ? read : null
}

export function useListening(
  /** Null in a build without voice notes: nothing here shows then. */
  listening: DocumentListening | null,
  session: PdfEditSession,
  ctx: PdfWorkspaceContext,
): ListeningHook {
  const { model, mode, canEdit, lang, t, viewer, currentPage } = ctx
  const { services, store } = session
  const edits = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const view = useSyncExternalStore(listening?.subscribe ?? never, listening?.getView ?? noView)
  const looking = mode === 'view'
  const inTextView = usePdfLook().view === 'text'

  const saved = useSavedRecordings(session, ctx)
  const known = saved?.recordings ?? null
  const recordings = useMemo(() => recordingsNow(edits, known ?? NOTHING), [edits, known])
  const isThere = hasVoiceNotes && (recordings.length > 0 || (saved?.named && known === null))

  // ---- opening ---------------------------------------------------------------------

  const [listOpen, setListOpen] = useState(false)
  /** Pressed before the file was read */
  const [waiting, setWaiting] = useState(false)
  const start = () => {
    if (saved?.named && known === null) setWaiting(true)
    else if (recordings.length === 1) void listening?.open(recordings[0]!)
    else setListOpen(true)
  }
  const startRef = useRef(start)
  startRef.current = start
  useEffect(() => {
    if (!waiting || known === null) return
    setWaiting(false)
    startRef.current()
  }, [waiting, known])

  const close = useCallback(() => {
    setWaiting(false)
    listening?.close()
  }, [listening])
  useEffect(() => {
    if (looking) return
    close()
    setListOpen(false)
  }, [looking, close])
  // it was taken out of the document, by an undo or by hand
  const id = view?.recording.id ?? null
  const isGone = id !== null && known !== null && !recordings.some((r) => r.id === id)
  useEffect(() => {
    if (isGone) close()
  }, [isGone, close])

  // ---- the strokes -------------------------------------------------------------------

  const [inkReady, setInkReady] = useState(isInkEngineReady)
  const ink = savedInkStoreFor(model, services.engine)
  const inkRead = useSyncExternalStore(ink.subscribe, ink.version)
  useEffect(() => {
    if (id === null) return
    ink.request([0])
    void initInkEngine().then(
      () => setInkReady(true),
      () => {},
    )
  }, [id, ink])

  const strokes = useMemo(
    () => {
      if (id === null || !inkReady) return NO_ITEMS
      const pages = model.pages.length + edits.blankPages.length
      return Array.from({ length: pages }, (_, pageIndex) =>
        edits.deleted.has(pageIndex)
          ? NO_ITEMS
          : pageInkStrokes({
              pageIndex,
              drawings: edits.drawings,
              saved: ink.get(pageIndex),
              annotDeletes: edits.annotDeletes,
              annotMoves: edits.annotMoves,
            }),
      )
        .flat()
        .filter(({ kind }) => kind === 'ink')
    },
    // `inkRead` names what of the file was read so far
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id === null, inkReady, inkRead, ink, model, edits],
  )
  const listened = useMemo(
    () => (id === null || strokes.length === 0 ? null : listenedPages(strokes, id)),
    [strokes, id],
  )
  const tappable = useMemo(() => {
    const ids = new Set(recordings.map((r) => r.id))
    const byPage = new Map<number, InkStrokeItem[]>()
    for (const item of strokes) {
      if (!item.recorded || !ids.has(item.recorded.id)) continue
      const list = byPage.get(item.pageIndex)
      if (list) list.push(item)
      else byPage.set(item.pageIndex, [item])
    }
    return byPage
  }, [strokes, recordings])

  // what was drawn last stays a moment after the end
  const [leaving, setLeaving] = useState<{ id: string; ink: ListenedPages } | null>(null)
  const last = useRef<typeof leaving>(null)
  useEffect(() => {
    if (id !== null && listened) {
      last.current = { id, ink: listened }
      setLeaving(null)
      return
    }
    if (!last.current) return
    setLeaving(last.current)
    last.current = null
    const timer = setTimeout(() => setLeaving(null), LINGER_MS)
    return () => clearTimeout(timer)
  }, [id, listened])
  // the drawing layer renders in the same pass, before this hook: it is told for the next one
  const keys = listened?.keys ?? null
  const [, tellLayer] = useState(0)
  useEffect(() => {
    if (holdListened(services, keys)) tellLayer((n) => n + 1)
  }, [keys, services])

  const player = view?.player ?? null
  const times = useMemo(
    () => (player && listened && id !== null ? strokeTimes(player, listened.timed, id) : null),
    [player, listened, id],
  )
  useEffect(() => () => times?.stop(), [times])

  // ---- from page to page ---------------------------------------------------------------

  const follows = useRef(true)
  const movedAt = useRef(-Infinity)
  const shownPage = useRef(currentPage)
  useEffect(() => {
    if (shownPage.current === currentPage) return
    shownPage.current = currentPage
    if (performance.now() - movedAt.current > OWN_MOVE_MS) follows.current = false
  }, [currentPage])
  useEffect(() => {
    follows.current = true
  }, [player])
  useEffect(() => {
    // the text without the pages has no strokes to go to: it is only listened to
    if (!times || !listened || id === null || inTextView) return
    let page: number | null = null
    let before = times.getMs()
    return times.subscribe(() => {
      const atMs = times.getMs()
      // going back is the person's doing, as is going to another place: it follows from there, also
      // to the page it led to last
      if (atMs < before) {
        follows.current = true
        page = null
      }
      before = atMs
      const written = pageWritten(listened.timed, id, atMs)
      if (written === null || written === page) return
      page = written
      if (!follows.current || written === shownPage.current) return
      movedAt.current = performance.now()
      viewer?.scrollToPage(written)
    })
  }, [times, listened, id, viewer, inTextView])

  const goTo = useCallback(
    (item: InkStrokeItem) => {
      const from = listenFrom(item)
      const recording = recordings.find((r) => r.id === from?.id)
      if (!from || !recording) return
      follows.current = true
      void listening?.open(recording, from.ms)
    },
    [listening, recordings],
  )

  // ---- what the Workspace gets -----------------------------------------------------------

  // while the bar is there, the row leads to the list: to another recording, a new name, or deleting
  const barShown = looking && (view !== null || waiting)
  // Back ends the listening, and leaves the document when pressed again
  useBackLayer(barShown, close)
  const moreItems = useMemo(
    (): EditorQuickActionItem[] =>
      isThere && looking
        ? [
            {
              id: 'pdfListen',
              section: 'read',
              label: t(barShown ? 'pdfRecordList' : 'pdfRecordListen'),
              icon: <IconVoiceMic size={iconPx('m')} />,
              onPress: () => (barShown ? setListOpen(true) : startRef.current()),
            },
          ]
        : [],
    [isThere, looking, barShown, t],
  )
  const shown = id !== null && listened ? { id, ink: listened } : leaving
  const chrome: PdfWorkspaceChrome = {
    moreItems,
    ...(barShown ? { bottomBar: <ListenBar view={view} lang={lang} t={t} onClose={close} /> } : {}),
    ...(looking && shown
      ? {
          renderPageOverlay: (page: PdfPageOverlayContext) =>
            page.rendered ? (
              <ListenedInk
                page={page}
                items={shown.ink.pages.get(page.pageIndex) ?? NO_ITEMS}
                id={shown.id}
                times={id === null ? null : times}
                tappable={(id !== null && tappable.get(page.pageIndex)) || NO_ITEMS}
                onTap={goTo}
              />
            ) : null,
        }
      : {}),
    stageExtras:
      looking && isThere ? (
        <RecordingsSheet
          open={listOpen}
          recordings={recordings}
          canEdit={canEdit}
          lang={lang}
          t={t}
          onListen={(recording) => void listening?.open(recording)}
          onRename={(recording, name) =>
            void services.dispatch([{ op: 'renameRecording', id: recording.id, name }])
          }
          onDelete={(recording) => {
            const plan = services.dispatch([{ op: 'removeRecording', id: recording.id }])
            if (plan.failures.length > 0) return
            const after = services.getEdits()
            services.showToast({
              message: t('pdfRecordDeleted'),
              action: {
                label: t('undo'),
                // not what was done since
                onPress: () => void (services.getEdits() === after && services.undo()),
              },
            })
          }}
          onClose={() => setListOpen(false)}
        />
      ) : undefined,
  }
  return { chrome, listened: looking && view ? (listened?.hiddenAnnotIds ?? NO_ANNOTS) : null }
}
