// The opened PDF as App holds it: the view-mode Workspace (EditorShell + document
// area) and sharing. Edit mode, saving and recovery copies come on top of this
// through `PdfDocumentOptions` (PDF-T4).
import './pdfView.css'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import { openExternalUrl } from '@genoffice/mobile-bridge/home'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { withFileContent } from '@genoffice/mobile-bridge/file-content'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { SearchMatch } from '../../../../../../pdf/src/renderer/search'
import { translateMobile, type MobileStringKey } from '../../../i18n/strings'
import { useKeepScreenOn } from '../../../home/keepScreenOn'
import { Button, EmptyState, FloatingFreeze, PageIndicator, iconPx } from '../../../ds'
import { HomePageGridIcon } from '../../../components/icons/home'
import { useBackLayer } from '../../../shell/backStack'
import { EditorShell, type EditorQuickActionItem } from '../../../shell/EditorShell'
import { useViewportLayout } from '../../../shell/useViewportLayout'
import type { EditorDocument, EditorHost, EditorWorkspaceProps } from '../../editorKind'
import { IconPdfBookmark, IconPdfGoToPage, IconPdfLock, IconPdfSearch } from './icons'
import type { PdfOpenedDocument } from './model'
import { resolveDestPageIndex } from './outline'
import { PdfGoToPageSheet } from './PdfGoToPageSheet'
import { contentsPlace } from './marks/contentsPlace'
import { currentRowOf, useContentsRows, type MarksSource } from './marks/MarksLists'
import type { PdfMarksChrome } from './marks/marksChrome'
import { createNavTabs, PdfNavPanel } from './marks/PdfNavPanel'
import { PdfMarks, type PdfMarksHandle } from './marks/PdfMarks'
import { createReadingPlaces } from './marks/readingPlace'
import { hitsByPage, PdfSearchBar, searchPdf, type PdfWritingSearch } from './PdfSearchBar'
import { pagesBeside } from './layout'
import { IconPdfLook } from './look/icons'
import { usePdfLook } from './look/lookPrefs'
import { PdfLookSheet } from './look/PdfLookSheet'
import { PdfTextView, type PdfTextViewHandle, type PdfTextViewProps } from './text/PdfTextView'
import {
  INITIAL_PDF_VIEW_STATE,
  PdfViewer,
  type PdfPageHits,
  type PdfPageOverlayContext,
  type PdfPenDirect,
  type PdfViewerHandle,
  type PdfViewState,
} from './PdfViewer'
import type { PageGrowth } from './pageGrowth'
import { pagesMovedTo } from './pagesMoved'
import { writingOnPages } from './pagePresses'
import { AnnotationMode } from './pdfjs'
import type { PdfPageSlots } from './pendingPages'
import type { PdfReadOnlyReason } from './readOnly'
import type { PdfSelectionOptions } from './PdfTextSelection'
import { shownPageGeom } from './shownPage'
import type { PdfPageMarks, PdfPageNote } from './thumbs/pageMarks'
import { createPagePanelOpen } from './thumbs/pagePanelPref'
import { PdfPageThumbPanel, PdfPageThumbSheet } from './thumbs/PdfPageThumbs'
import { IconSidePane } from './side/icons'
import { PdfSidePane, type PdfSidePaneHandle } from './side/PdfSidePane'
import type { ThumbSource } from './thumbs/thumbDrawer'

/** What the Workspace hands an extension (edit mode, features) on every render. */
export interface PdfWorkspaceContext {
  readonly model: PdfOpenedDocument
  readonly mode: DocumentMode
  /** App's permission and the document's own read-only judgment together. */
  readonly canEdit: boolean
  readonly lang: Lang
  readonly t: (key: MobileStringKey, params?: Params) => string
  /** The document area; null before it mounted. */
  readonly viewer: PdfViewerHandle | null
  /** The page the person looks at, 0-based original index. */
  readonly currentPage: number
  /** Switches the document to edit mode (the app bar's [Edit]); `mode` follows later. */
  readonly enterEdit: () => void
}

/** What an extension adds to the Workspace. Every field is optional. */
export interface PdfWorkspaceChrome {
  /** Edit toolbar buttons (App shows them in edit mode; 'undo'/'redo' go to the app bar). */
  readonly quickActions?: readonly EditorQuickActionItem[]
  /** Opt out of the shell's default edit toolbar when a feature shows its own bar. */
  readonly showDefaultEditToolbar?: boolean
  /** One line over the pages; it takes the place of the read-only reason while it shows. */
  readonly notice?: ReactNode
  /** The sentence being read aloud, for the text without the pages. */
  readonly spoken?: PdfTextViewProps['spoken']
  /** The tape over the pages, for the text without them. */
  readonly tape?: PdfTextViewProps['tape']
  /** The text of this page was wanted and it has none, being a scan. */
  readonly onNoText?: (pageIndex: number) => void
  /** Find went through the document's text without a hit. */
  readonly onSearchMiss?: () => void
  /** Find looks through handwriting too. */
  readonly writingSearch?: PdfWritingSearch
  /** Rows appended to the [⋯] sheet after search, outline and go to page. */
  readonly moreItems?: readonly EditorQuickActionItem[]
  /** View mode: round buttons on the floating row (in the app bar from 840px), before the AI. */
  readonly viewTools?: readonly EditorQuickActionItem[]
  /**
   * View mode: the one bar under the pages (an EditBar, or one with its bottom inset). The
   * floating row and the page chip step aside for it.
   */
  readonly bottomBar?: ReactNode
  /** Drawn inside the document stage above the pages (floating bars, sheets). */
  readonly stageExtras?: ReactNode
  /** Drawn inside each page box, over the bitmap, links and search hits. */
  readonly renderPageOverlay?: (page: PdfPageOverlayContext) => ReactNode
  /** A page whose overlay stays wherever the view goes, by 0-based page (see PdfViewer). */
  readonly keepPage?: number
  /** Unsaved page rotations (clockwise degrees) by 0-based page. */
  readonly rotationDeltas?: ReadonlyMap<number, number>
  /** Unsaved page margins by 0-based page (spec S11; see PdfViewer). */
  readonly pageGrowth?: ReadonlyMap<number, PageGrowth>
  /** Pages added while editing and where they show (spec S11 "note pages"; see PdfViewer). */
  readonly pageSlots?: PdfPageSlots
  /** PDF.js annotation mode of the page bitmaps (see PdfPageCanvas). */
  readonly annotationMode?: number
  /** Saved annotations to leave out of each page's bitmap, by 0-based page (see PdfPageCanvas). */
  readonly hiddenAnnotIds?: ReadonlyMap<number, readonly string[]>
  /** The same for the pages alone, while a layer draws some of them there: the previews keep them. */
  readonly hiddenOnPages?: ReadonlyMap<number, readonly string[]>
  readonly hideFastScrollbar?: boolean
  readonly textSelection?: Partial<Omit<PdfSelectionOptions, 'lang'>>
  /** A pen on a page writes at once while no tool is on (spec S4); left out, a pen scrolls like a finger. */
  readonly penDirect?: PdfPenDirect
  /** A pen is writing right now (palm rejection; see PdfViewer). */
  readonly penDown?: () => boolean
  /** The unsaved work over the page bitmaps, for the page previews. */
  readonly pageMarks?: PdfPageMarks
  /** What the previews say of pages about to go or to move, by original index. */
  readonly pageNotes?: ReadonlyMap<number, PdfPageNote>
  /** The bookmarks on pages and the contents with their unsaved changes. */
  readonly marks?: PdfMarksChrome
}

export interface PdfDocumentOptions {
  /**
   * A hook called on every Workspace render (keep its identity stable per
   * document); it may use React state. Later tasks bring edit mode through it.
   */
  readonly useExtension?: (ctx: PdfWorkspaceContext) => PdfWorkspaceChrome
  /**
   * Where the zoom and position live while the Workspace is not mounted; pass the
   * same one to keep the view when the document is reloaded (after a save).
   */
  readonly keptView?: PdfKeptView
  /**
   * The document on screen when it can be replaced (a save reloads it). The Workspace
   * then stays mounted and swaps only the document area to the new model. The shell
   * and the sheets hold history entries of the app's back stack, which steps back
   * asynchronously on a close but pushes at once on an open; remounting them would
   * drop and re-arm those entries in one moment, the history would drift from the
   * stack, and [Done] could go back past the app's first entry.
   */
  readonly modelSource?: PdfModelSource
  /** Optional jump target from multi-document search (applied once on first mount). */
  readonly initialLocation?: DocumentJumpTarget
}

/** A replaceable document model (the edit session's). */
export interface PdfModelSource {
  getModel(): PdfOpenedDocument
  subscribeModel(listener: () => void): () => void
  /** True once the underlying PDF.js document was destroyed and reload failed. */
  isLost?(): boolean
}

/** Zoom and position of a document, kept outside its Workspace. */
export interface PdfKeptView {
  get(): PdfViewState
  set(view: PdfViewState): void
}

const READ_ONLY_KEYS: Record<PdfReadOnlyReason, MobileStringKey> = {
  encrypted: 'pdfViewReadOnlyEncrypted',
  damaged: 'pdfViewReadOnlyDamaged',
}

const noExtension = (): PdfWorkspaceChrome => ({})

/** A key per document model, so the parts drawn from one model restart with the next. */
const modelKeys = new WeakMap<PdfOpenedDocument, number>()
let modelKeySeq = 0
function modelKey(model: PdfOpenedDocument): number {
  let key = modelKeys.get(model)
  if (key === undefined) {
    modelKeySeq += 1
    key = modelKeySeq
    modelKeys.set(model, key)
  }
  return key
}

const fixedSource = (model: PdfOpenedDocument): PdfModelSource => ({
  getModel: () => model,
  subscribeModel: () => () => {},
})

export function createKeptView(initial: PdfViewState = INITIAL_PDF_VIEW_STATE): PdfKeptView {
  let value = initial
  return {
    get: () => value,
    set: (next: PdfViewState) => {
      value = next
    },
  }
}

/** Share: the file as it is on disk, or — for a document with no file yet — its bytes. */
export async function sharePdfOriginal(
  client: MobileClient,
  session: MobileDocSession,
  model: Pick<PdfOpenedDocument, 'isUntitled' | 'fromRecovery' | 'originalBytes'>,
): Promise<void> {
  if (model.isUntitled || model.fromRecovery) {
    await withFileContent(client, model.originalBytes, (content) =>
      client.shareFile({
        sessionId: session.sessionId,
        suggestedName: session.name,
        mode: 'edited',
        ...content,
      }),
    )
    return
  }
  await client.shareFile({
    sessionId: session.sessionId,
    suggestedName: session.name,
    mode: 'original',
  })
}

/** Room for the longest number this document shows, not for any: larger text needs the row. */
const pageChipWidth = (pageCount: number, pairs: boolean): string => {
  const digits = String(pageCount).length
  const signs = pairs ? 3 * digits + 4 : 2 * digits + 3
  return `max(var(--m-hit), calc(${signs}ch + 2 * var(--m-space-3)))`
}

export function startPdfDocument(
  host: EditorHost,
  model: PdfOpenedDocument,
  options: PdfDocumentOptions = {},
): EditorDocument {
  const kept = options.keptView ?? createKeptView()
  const useExtension = options.useExtension ?? noExtension
  const source = options.modelSource ?? fixedSource(model)
  let pendingInitialJump = options.initialLocation?.kind === 'pdf' ? options.initialLocation : null

  function PdfWorkspace({ frame, mode, canEdit, lang }: EditorWorkspaceProps) {
    useKeepScreenOn(host.client, mode === 'view')
    const model = useSyncExternalStore(source.subscribeModel, source.getModel)
    const lost = useSyncExternalStore(source.subscribeModel, () => source.isLost?.() ?? false)
    const t = useCallback(
      (key: MobileStringKey, params?: Params) => translateMobile(lang, key, params),
      [lang],
    )
    const viewerRef = useRef<PdfViewerHandle>(null)
    const textRef = useRef<PdfTextViewHandle>(null)
    const look = usePdfLook()
    const textShown = look.view === 'text' && mode === 'view' && !lost
    const [searchOpen, setSearchOpen] = useState(false)
    const marksRef = useRef<PdfMarksHandle>(null)
    const [goToOpen, setGoToOpen] = useState(false)
    const [lookOpen, setLookOpen] = useState(false)
    // another place of the document beside it (wide windows), and where that is
    const [sideOpen, setSideOpen] = useState(false)
    const sideRef = useRef<PdfSidePaneHandle>(null)
    const sideView = useRef<PdfViewState>(INITIAL_PDF_VIEW_STATE)
    const onSideViewChange = useCallback((view: PdfViewState) => void (sideView.current = view), [])
    const closeSearch = useCallback(() => setSearchOpen(false), [])
    useBackLayer(searchOpen, closeSearch)
    const handleOpenExternalUrl = useCallback((url: string) => {
      void openExternalUrl(host.client, url).catch(() => {})
    }, [])
    const [hits, setHits] = useState<Map<number, PdfPageHits> | null>(null)
    const [currentPage, setCurrentPage] = useState(0)
    const currentPageRef = useRef(currentPage)
    currentPageRef.current = currentPage
    const [fitted, setFitted] = useState(true)
    // the view the document had when its viewer last unmounted (read per mount and per
    // model: the viewer of a reloaded document starts where the previous one was)
    const [startView, setStartView] = useState(kept.get)
    const [shownModel, setShownModel] = useState(model)
    if (shownModel !== model) {
      // a reloaded document: the search results and the search of the old one end
      setShownModel(model)
      setStartView(kept.get())
      // `kept` followed the pages when the file was written (edit/startPdfEditDocument.tsx)
      const moved = pagesMovedTo(model)
      if (moved) {
        setCurrentPage(moved.page(currentPage))
        sideView.current = moved.view(sideView.current)
      }
      setHits(null)
      setSearchOpen(false)
    }

    // the pages come back where the text was read, and the text begins at the page looked at
    const [textWas, setTextWas] = useState(textShown)
    if (textWas !== textShown) {
      setTextWas(textShown)
      setStartView(kept.get())
    }
    /** Whoever leads to a page leads to it on what is on screen: the pages or the text. */
    const shownView = useMemo(
      (): PdfViewerHandle => ({
        scrollToPage: (page) => (textRef.current ?? viewerRef.current)?.scrollToPage(page),
        scrollToPageRect: (page, rect, where) =>
          textRef.current
            ? textRef.current.scrollToPageRect(page, rect)
            : viewerRef.current?.scrollToPageRect(page, rect, where),
        fitToWidth: () => viewerRef.current?.fitToWidth(),
        getScale: () => viewerRef.current?.getScale() ?? kept.get().scale,
        getCurrentPage: () => viewerRef.current?.getCurrentPage() ?? currentPageRef.current,
        getRenderWindow: () => viewerRef.current?.getRenderWindow() ?? null,
        getReadingPlace: () =>
          viewerRef.current?.getReadingPlace() ?? { position: positionRef.current, fraction: 1 },
      }),
      [],
    )

    const effectiveCanEdit = !lost && canEdit && model.readOnlyReason === null
    const chrome = useExtension({
      model,
      mode,
      canEdit: effectiveCanEdit,
      lang,
      t,
      // One handle that never changes: what the editing side makes keeps the handle and comes back as
      // props of the viewer, so a handle made in each render would keep every render before it alive.
      viewer: shownView,
      currentPage,
      enterEdit: frame.onEnterEdit,
    })

    // the contents and the bookmarks follow the place that is read, not every render
    const positionRef = useRef(0)
    const [places] = useState(() => createReadingPlaces(() => shownView.getReadingPlace()))
    const [navTabs] = useState(createNavTabs)
    const contents = useContentsRows(model, chrome.marks)
    const marksEditing = chrome.marks?.editing
    const markedHere = chrome.marks?.bookmarks.some((b) => b.pageIndex === currentPage) ?? false
    const marksSourceRef = useRef<MarksSource>(null as never)
    const showMarksRef = useRef(() => {})
    const toggleSideRef = useRef(() => {})

    // the page previews: a docked panel on wide windows, a sheet on narrow ones
    const { isTablet, windowClass } = useViewportLayout()
    const penDownRef = useRef(chrome.penDown)
    penDownRef.current = chrome.penDown
    // it moves the pages: not under a stroke (a hand resting on its button)
    const [panelOpen] = useState(() =>
      createPagePanelOpen(() => writingOnPages(penDownRef.current)),
    )
    const [thumbSheetOpen, setThumbSheetOpen] = useState(false)
    const closeThumbSheet = useCallback(() => setThumbSheetOpen(false), [])
    useLayoutEffect(() => {
      if (!thumbSheetOpen || !isTablet) return
      // turned or widened with the sheet open: the panel goes on from there
      setThumbSheetOpen(false)
      panelOpen.takeOver()
    }, [isTablet, panelOpen, thumbSheetOpen])
    const goToPage = shownView.scrollToPage

    const goToDest = useCallback(
      async (dest: unknown) => {
        const index = await resolveDestPageIndex(model.proxy, dest)
        if (index !== null) shownView.scrollToPage(index)
      },
      [model, shownView],
    )
    const goToMatch = useCallback(
      (match: Pick<SearchMatch, 'pageIndex' | 'rects'>) => {
        const rect = match.rects[0]
        if (rect) shownView.scrollToPageRect(match.pageIndex, rect)
        else shownView.scrollToPage(match.pageIndex)
      },
      [shownView],
    )

    useEffect(() => {
      const target = pendingInitialJump
      if (!target || model.pages.length === 0) return
      pendingInitialJump = null
      const pageIndex = Math.max(0, Math.min(model.pages.length - 1, target.page - 1))
      const raf = requestAnimationFrame(() => {
        shownView.scrollToPage(pageIndex)
      })
      let cancelled = false
      const query = target.query.trim()
      if (query) {
        void searchPdf(model, query)
          .catch(() => [])
          .then((found) => {
            if (cancelled || found.length === 0) return
            const onPageIdx = found.findIndex((m) => m.pageIndex === pageIndex)
            const activeIdx = onPageIdx >= 0 ? onPageIdx : 0
            setHits(hitsByPage(found, activeIdx, query))
            const chosen = found[activeIdx]
            if (chosen && chosen.pageIndex === pageIndex) {
              goToMatch(chosen)
            }
          })
      }
      return () => {
        cancelled = true
        cancelAnimationFrame(raf)
      }
    }, [model, goToMatch, shownView])
    const onViewChange = useCallback(
      (view: PdfViewState) => {
        kept.set(view)
        places.moved()
      },
      [places],
    )
    const labels = useMemo(
      () => ({
        page: (pageNo: number) => t('pdfViewPageLabel', { page: pageNo }),
        brokenPage: t('pdfViewPageBroken'),
        internalLink: t('pdfViewInternalLink'),
        scrollbar: t('pdfViewFastScrollbar'),
        scrollPosition: (page: number, count: number) => t('pdfViewPageIndicator', { page, count }),
      }),
      [t],
    )

    const shownOrder = chrome.pageSlots?.order
    // the indicator and Go to page count the pages shown, added ones included
    const pageCount = shownOrder?.length ?? model.pages.length
    const viewBar = mode === 'view' ? chrome.bottomBar : undefined
    const chipShown = pageCount > 0 && chrome.showDefaultEditToolbar !== false && !viewBar
    const moreItems = useMemo(
      (): EditorQuickActionItem[] => [
        {
          // no sheet and no history entry; focusing the field in the tap itself lets
          // the on-screen keyboard come up
          id: 'pdfSearch',
          section: 'find',
          label: t('pdfViewSearch'),
          icon: <IconPdfSearch size={iconPx('m')} />,
          onPress: () => setSearchOpen(true),
        },
        {
          id: 'pdfOutline',
          section: 'find',
          label: t('pdfMarksTitle'),
          icon: <IconPdfBookmark size={iconPx('m')} />,
          onPress: () => showMarksRef.current(),
        },
        {
          id: 'pdfPageThumbs',
          section: 'find',
          label: t('homePageThumbnails'),
          icon: <HomePageGridIcon size={iconPx('m')} />,
          // wide windows have the panel's button in the header
          only: 'narrow',
          onPress: () => setThumbSheetOpen(true),
        },
        // the chip goes there too, while it shows
        ...(chipShown
          ? []
          : [
              {
                id: 'pdfGoToPage',
                section: 'find',
                label: t('pdfViewGoToPage'),
                icon: <IconPdfGoToPage size={iconPx('m')} />,
                onPress: () => setGoToOpen(true),
              } as const,
            ]),
        {
          id: 'pdfLook',
          section: 'read',
          label: t('pdfLookTitle'),
          icon: <IconPdfLook size={iconPx('m')} />,
          onPress: () => setLookOpen(true),
        },
        {
          id: 'pdfSide',
          section: 'read',
          label: t('pdfLookSide'),
          icon: <IconSidePane size={iconPx('m')} />,
          only: 'wide',
          onPress: () => toggleSideRef.current(),
        },
        ...(chrome.moreItems ?? []),
      ],
      [t, chrome.moreItems, chipShown],
    )
    const fitToWidth = useCallback(() => viewerRef.current?.fitToWidth(), [])
    const viewTools = useMemo(
      (): EditorQuickActionItem[] => [
        // The text always has the width of the window. A header has no place to keep for it, as the
        // row over the pages has: it leads there, so the others stay where they are when it goes.
        ...(textShown || (isTablet && fitted)
          ? []
          : [
              {
                id: 'fitWidth',
                label: t('fitToWidth'),
                showLabel: true,
                visible: !fitted,
                onPress: fitToWidth,
              },
            ]),
        ...(chrome.viewTools ?? []),
        ...(marksEditing
          ? [
              {
                id: 'bookmark',
                label: t('pdfMarksToggle'),
                icon: <IconPdfBookmark filled={markedHere} size={iconPx('m')} />,
                pressed: markedHere,
                onPress: () => {
                  const { page, nameHere } = marksSourceRef.current
                  const at = page()
                  void nameHere().then((title) => marksEditing.toggle(at, title))
                },
              },
            ]
          : []),
      ],
      [t, fitToWidth, fitted, isTablet, textShown, chrome.viewTools, marksEditing, markedHere],
    )

    const shownPage = shownOrder ? Math.max(0, shownOrder.indexOf(currentPage)) : currentPage
    positionRef.current = shownPage
    const beside = pagesBeside(shownPage, textShown ? 'one' : look.spread, pageCount)
    const documentPages = model.pages.length
    const thumbOrder = useMemo(
      () => shownOrder ?? Array.from({ length: documentPages }, (_, i) => i),
      [shownOrder, documentPages],
    )
    /** The text moved on to another page: the pages will show that one. */
    const onTextPage = useCallback(
      (pageIndex: number) => {
        setCurrentPage(pageIndex)
        if (pageIndex === currentPageRef.current) return
        const at = shownOrder ? Math.max(0, shownOrder.indexOf(pageIndex)) : pageIndex
        kept.set({
          ...kept.get(),
          anchorPage: at,
          anchorFraction: 0,
          wentTo: at,
          current: undefined,
        })
        places.moved()
      },
      [shownOrder, places],
    )
    const { rotationDeltas, pageGrowth, pageSlots, hiddenAnnotIds, annotationMode, pageMarks } =
      chrome
    // pages were added, taken out or put in another order: the next file numbers them anew
    const renumbers = pageSlots !== undefined || chrome.pageNotes !== undefined
    const thumbSource = useMemo((): ThumbSource => {
      const pending = pageSlots?.pending
      return {
        doc: model.proxy,
        pageCount: model.pages.length,
        geomOf: (i) => shownPageGeom(model, i, { rotationDeltas, pageGrowth, pending }),
        paperOf: (i) => {
          const added = pending?.get(i)
          return added ? { paper: added.paper, style: added.paperStyle } : null
        },
        broken: (i) => model.failedPages.has(i + 1),
        annotationMode: annotationMode ?? AnnotationMode.ENABLE,
        hiddenAnnotIds,
        renumbers,
        marks: pageMarks,
        penDown: () => penDownRef.current?.() ?? false,
        onScreen: (i) => {
          const shown = viewerRef.current?.getRenderWindow()
          const at = pageSlots ? pageSlots.order.indexOf(i) : i
          return shown ? at >= shown.first && at <= shown.last : false
        },
      }
    }, [
      model,
      rotationDeltas,
      pageGrowth,
      pageSlots,
      renumbers,
      hiddenAnnotIds,
      annotationMode,
      pageMarks,
    ])
    const place = useMemo(
      () => contentsPlace(model, { rotationDeltas, pageGrowth, pageSlots }),
      [model, rotationDeltas, pageGrowth, pageSlots],
    )
    const marksSource: MarksSource = {
      model,
      marks: chrome.marks,
      t,
      places,
      ...place,
      onGoTo: (pageIndex, top) =>
        top === null
          ? shownView.scrollToPage(pageIndex)
          : shownView.scrollToPageRect(pageIndex, [0, top, 1, top], 'top'),
      onOpenExternalUrl: handleOpenExternalUrl,
      page: () => currentPageRef.current,
      async nameHere() {
        const at = currentPageRef.current
        // the entry the person reads under now, not once the contents were read
        const reads = places.get()
        const rows = await contents.want()
        const row = rows[currentRowOf(rows, { places: { ...places, get: () => reads }, ...place })]
        return row?.title || t('pdfViewPageLabel', { page: place.positionOf(at) + 1 })
      },
    }
    marksSourceRef.current = marksSource
    // it makes room for the AI and for a window too narrow for two, and comes back after them
    const sideShown = sideOpen && isTablet && !lost && !(frame.aiEnabled && frame.aiPanelOpen)
    useBackLayer(sideShown, () => setSideOpen(false))
    toggleSideRef.current = () => {
      if (sideShown) return setSideOpen(false)
      if (!sideOpen) {
        const { position } = shownView.getReadingPlace()
        sideView.current = { ...INITIAL_PDF_VIEW_STATE, anchorPage: position, wentTo: position }
      }
      if (frame.aiPanelOpen) frame.onAiPanelOpenChange?.(false)
      setSideOpen(true)
    }
    showMarksRef.current = () => {
      if (!isTablet) return marksRef.current?.open()
      // the panel has them; it was making room for the AI where both do not fit
      if (navTabs.get() === 'pages') navTabs.set('contents')
      if (frame.aiPanelOpen && windowClass !== 'large') frame.onAiPanelOpenChange?.(false)
      if (!panelOpen.set(true)) marksRef.current?.open()
    }
    if (lost) {
      return (
        <EditorShell
          {...frame}
          canEdit={false}
          quickActions={[]}
          moreItems={[]}
          viewTools={[]}
          onFitToWidth={fitToWidth}
        >
          <div className="m-pdf-stage" data-testid="pdf-stage">
            <EmptyState
              plain
              icon={<IconPdfLock size={iconPx('xl')} />}
              title={t('pdfEditReloadFailed')}
              action={
                <Button
                  variant="primary"
                  onClick={frame.onBack}
                  data-testid="pdf-reload-lost-close"
                >
                  {t('back')}
                </Button>
              }
              testId="pdf-reload-lost"
            />
          </div>
        </EditorShell>
      )
    }
    return (
      <EditorShell
        {...frame}
        canEdit={effectiveCanEdit}
        quickActions={chrome.quickActions ?? []}
        showDefaultEditToolbar={chrome.showDefaultEditToolbar}
        moreItems={moreItems}
        viewTools={viewTools}
        viewBar={viewBar}
        onFitToWidth={fitToWidth}
        startPanel={
          pageCount > 0
            ? {
                label: t('homePageThumbnails'),
                icon: <HomePageGridIcon size={iconPx('m')} />,
                open: panelOpen,
                testId: 'pdf-page-panel-toggle',
                content: (
                  <PdfNavPanel
                    tabs={navTabs}
                    source={marksSource}
                    contents={contents}
                    onEditContents={() => marksRef.current?.editContents()}
                    onMenu={(mark) => marksRef.current?.menu(mark)}
                    pages={
                      <PdfPageThumbPanel
                        source={thumbSource}
                        order={thumbOrder}
                        current={shownPage}
                        notes={chrome.pageNotes}
                        t={t}
                        onPick={goToPage}
                        penDown={chrome.penDown}
                      />
                    }
                  />
                ),
              }
            : undefined
        }
      >
        <div className="m-pdf-stage" data-paper={look.paper} data-testid="pdf-stage">
          {/* one line at a time: the app's own notice, then the document's, then the reason */}
          {frame.noticeBanner ? null : chrome.notice}
          {model.readOnlyReason !== null && !(chrome.notice && !frame.noticeBanner) && (
            <div className="m-pdf-readonly" role="status" data-testid="pdf-readonly-reason">
              <IconPdfLock size={iconPx('s')} />
              <span>{t(READ_ONLY_KEYS[model.readOnlyReason])}</span>
            </div>
          )}
          <FloatingFreeze active={searchOpen} />
          {searchOpen && (
            <PdfSearchBar
              key={`search-${modelKey(model)}`}
              model={model}
              t={t}
              writing={chrome.writingSearch}
              onHitsChange={setHits}
              onGoToMatch={goToMatch}
              onMiss={chrome.onSearchMiss}
              onClose={() => setSearchOpen(false)}
            />
          )}
          <div className="m-pdf-panes">
            {textShown ? (
              <PdfTextView
                key={`text-${modelKey(model)}`}
                ref={textRef}
                model={model}
                startPage={currentPage}
                paper={look.paper}
                lang={lang}
                t={t}
                onCurrentPageChange={onTextPage}
                onOpenExternalUrl={handleOpenExternalUrl}
                hits={hits ?? undefined}
                spoken={chrome.spoken}
                tape={chrome.tape}
                onNoText={chrome.onNoText}
              />
            ) : (
              <PdfViewer
                key={`viewer-${modelKey(model)}`}
                ref={viewerRef}
                model={model}
                arrangement={look}
                darkPaper={look.paper === 'dark'}
                initialView={startView}
                onViewChange={onViewChange}
                onCurrentPageChange={setCurrentPage}
                onFitChange={setFitted}
                doubleTapFits={mode === 'view'}
                onGoToDest={(dest) => void goToDest(dest)}
                onOpenExternalUrl={handleOpenExternalUrl}
                hits={hits ?? undefined}
                rotationDeltas={chrome.rotationDeltas}
                pageGrowth={chrome.pageGrowth}
                pageSlots={chrome.pageSlots}
                annotationMode={chrome.annotationMode}
                hiddenAnnotIds={chrome.hiddenOnPages ?? chrome.hiddenAnnotIds}
                hideFastScrollbar={chrome.hideFastScrollbar}
                renderPageOverlay={chrome.renderPageOverlay}
                keepPage={chrome.keepPage}
                penDirect={chrome.penDirect}
                penDown={chrome.penDown}
                textSelection={{
                  enabled: true,
                  modeKey: mode,
                  // a pen held still on text picks it, as a finger does, while no tool is on (spec S4)
                  pen: mode === 'view' || chrome.penDirect !== undefined,
                  onPenHold: chrome.penDirect?.holdResult,
                  ...chrome.textSelection,
                  lang,
                }}
                labels={labels}
              />
            )}
            {sideShown && (
              <PdfSidePane
                key={`side-${modelKey(model)}`}
                ref={sideRef}
                model={model}
                looks={{ ...chrome, marks: chrome.pageMarks }}
                darkPaper={look.paper === 'dark'}
                initialView={sideView.current}
                onViewChange={onSideViewChange}
                penDown={chrome.penDown}
                labels={labels}
                t={t}
                onOpenExternalUrl={handleOpenExternalUrl}
                onSwap={() => {
                  const here = currentPageRef.current
                  const there = sideRef.current?.getCurrentPage() ?? here
                  sideRef.current?.scrollToPage(here)
                  shownView.scrollToPage(there)
                }}
                onClose={() => setSideOpen(false)}
              />
            )}
          </div>
          {chipShown && (
            <PageIndicator
              text={
                beside.first === beside.last
                  ? `${shownPage + 1} / ${pageCount}`
                  : `${beside.first + 1}–${beside.last + 1} / ${pageCount}`
              }
              label={
                beside.first === beside.last
                  ? t('pdfViewPageIndicator', { page: shownPage + 1, count: pageCount })
                  : t('pdfLookPagesOf', {
                      first: beside.first + 1,
                      last: beside.last + 1,
                      count: pageCount,
                    })
              }
              onPress={() => setGoToOpen(true)}
              maxInlineSize={pageChipWidth(pageCount, look.spread !== 'one' && !textShown)}
              testId="pdf-page-chip"
            />
          )}
          {chrome.stageExtras}
        </div>
        <PdfMarks
          ref={marksRef}
          source={marksSource}
          contents={contents}
          onEnterEdit={() => mode === 'view' && frame.onEnterEdit()}
        />
        <PdfLookSheet open={lookOpen} look={look} t={t} onClose={() => setLookOpen(false)} />
        <PdfGoToPageSheet
          open={goToOpen}
          pageCount={pageCount}
          currentPage={shownPage}
          t={t}
          onGo={(index) => goToPage(shownOrder?.[index] ?? index)}
          onClose={() => setGoToOpen(false)}
        />
        <PdfPageThumbSheet
          open={thumbSheetOpen && !isTablet}
          source={thumbSource}
          order={thumbOrder}
          current={shownPage}
          notes={chrome.pageNotes}
          t={t}
          onPick={goToPage}
          onClose={closeThumbSheet}
        />
      </EditorShell>
    )
  }

  return {
    async share(doc) {
      await sharePdfOriginal(host.client, doc.session, source.getModel()).catch(() => {})
    },
    async exportPdf(doc, target) {
      const current = source.getModel()
      if (current.encrypted) {
        host.showToast({ message: host.translate('homePrintProtected'), tone: 'error' })
        return null
      }
      if (target === 'print' && !doc.isUntitled) {
        return { kind: 'session-original', fileName: doc.session.name }
      }
      return { kind: 'bytes', bytes: current.originalBytes, fileName: doc.session.name }
    },
    Workspace: PdfWorkspace,
  }
}
