// The opened PDF as App holds it: the view-mode Workspace (EditorShell + document
// area) and sharing. Edit mode, saving and recovery copies come on top of this
// through `PdfDocumentOptions` (PDF-T4).
import './pdfView.css'
import {
  useCallback,
  useEffect,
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
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { SearchMatch } from '../../../../../../pdf/src/renderer/search'
import { translateMobile, type MobileStringKey } from '../../../i18n/strings'
import { useKeepScreenOn } from '../../../home/keepScreenOn'
import { Button, EmptyState, FloatingFreeze, PageIndicator, iconPx } from '../../../ds'
import { useBackLayer } from '../../../shell/backStack'
import { EditorShell, type EditorQuickActionItem } from '../../../shell/EditorShell'
import type { EditorDocument, EditorHost, EditorWorkspaceProps } from '../../editorKind'
import { IconPdfGoToPage, IconPdfLock, IconPdfOutline, IconPdfSearch } from './icons'
import type { PdfOpenedDocument } from './model'
import { resolveDestPageIndex } from './outline'
import { PdfGoToPageSheet } from './PdfGoToPageSheet'
import { PdfOutlineSheet } from './PdfOutlineSheet'
import { hitsByPage, PdfSearchBar, searchPdf } from './PdfSearchBar'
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
import type { PdfPageSlots } from './pendingPages'
import type { PdfReadOnlyReason } from './readOnly'
import type { PdfSelectionOptions } from './PdfTextSelection'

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
  /** Switches the document to edit mode (the app bar's [Edit]); `mode` follows later. */
  readonly enterEdit: () => void
}

/** What an extension adds to the Workspace. Every field is optional. */
export interface PdfWorkspaceChrome {
  /** Edit toolbar buttons (App shows them in edit mode; 'undo'/'redo' go to the app bar). */
  readonly quickActions?: readonly EditorQuickActionItem[]
  /** Opt out of the shell's default edit toolbar when a feature shows its own bar. */
  readonly showDefaultEditToolbar?: boolean
  /** Rows appended to the [⋯] sheet after search, outline and go to page. */
  readonly moreItems?: readonly EditorQuickActionItem[]
  /** Drawn inside the document stage above the pages (floating bars, sheets). */
  readonly stageExtras?: ReactNode
  /** Drawn inside each page box, over the bitmap, links and search hits. */
  readonly renderPageOverlay?: (page: PdfPageOverlayContext) => ReactNode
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
  readonly hideFastScrollbar?: boolean
  readonly textSelection?: Omit<PdfSelectionOptions, 'lang'>
  /** View mode: a pen on a page writes at once (spec S4); left out, a pen scrolls like a finger. */
  readonly penDirect?: PdfPenDirect
  /** A pen is writing right now (palm rejection; see PdfViewer). */
  readonly penDown?: () => boolean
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

function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

/** Share: the file as it is on disk, or — for a document with no file yet — its bytes. */
export async function sharePdfOriginal(
  client: MobileClient,
  session: MobileDocSession,
  model: Pick<PdfOpenedDocument, 'isUntitled' | 'fromRecovery' | 'originalBytes'>,
): Promise<void> {
  if (model.isUntitled || model.fromRecovery) {
    await client.shareFile({
      sessionId: session.sessionId,
      suggestedName: session.name,
      mode: 'edited',
      bytesBase64: bytesToBase64(model.originalBytes),
    })
    return
  }
  await client.shareFile({
    sessionId: session.sessionId,
    suggestedName: session.name,
    mode: 'original',
  })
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
    const [searchOpen, setSearchOpen] = useState(false)
    const [outlineOpen, setOutlineOpen] = useState(false)
    const [goToOpen, setGoToOpen] = useState(false)
    const closeSearch = useCallback(() => setSearchOpen(false), [])
    useBackLayer(searchOpen, closeSearch)
    const handleOpenExternalUrl = useCallback((url: string) => {
      void openExternalUrl(host.client, url).catch(() => {})
    }, [])
    const [hits, setHits] = useState<Map<number, PdfPageHits> | null>(null)
    const [currentPage, setCurrentPage] = useState(0)
    const [fitted, setFitted] = useState(true)
    // the view the document had when its viewer last unmounted (read per mount and per
    // model: the viewer of a reloaded document starts where the previous one was)
    const [startView, setStartView] = useState(kept.get)
    const [shownModel, setShownModel] = useState(model)
    if (shownModel !== model) {
      // a reloaded document: the search results and the search of the old one end
      setShownModel(model)
      setStartView(kept.get())
      setHits(null)
      setSearchOpen(false)
    }

    const effectiveCanEdit = !lost && canEdit && model.readOnlyReason === null
    const chrome = useExtension({
      model,
      mode,
      canEdit: effectiveCanEdit,
      lang,
      t,
      viewer: viewerRef.current,
      enterEdit: frame.onEnterEdit,
    })

    const goToDest = useCallback(
      async (dest: unknown) => {
        const index = await resolveDestPageIndex(model.proxy, dest)
        if (index !== null) viewerRef.current?.scrollToPage(index)
      },
      [model],
    )
    const goToMatch = useCallback((match: SearchMatch) => {
      const rect = match.rects[0]
      if (rect) viewerRef.current?.scrollToPageRect(match.pageIndex, rect)
      else viewerRef.current?.scrollToPage(match.pageIndex)
    }, [])

    useEffect(() => {
      const target = pendingInitialJump
      if (!target || model.pages.length === 0) return
      pendingInitialJump = null
      const pageIndex = Math.max(0, Math.min(model.pages.length - 1, target.page - 1))
      const raf = requestAnimationFrame(() => {
        viewerRef.current?.scrollToPage(pageIndex)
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
            setHits(hitsByPage(found, activeIdx))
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
    }, [model, goToMatch])
    const onViewChange = useCallback((view: PdfViewState) => kept.set(view), [])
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

    const moreItems = useMemo(
      (): EditorQuickActionItem[] => [
        {
          // no sheet and no history entry; focusing the field in the tap itself lets
          // the on-screen keyboard come up
          id: 'pdfSearch',
          label: t('pdfViewSearch'),
          icon: <IconPdfSearch size={iconPx('m')} />,
          onPress: () => setSearchOpen(true),
        },
        {
          id: 'pdfOutline',
          label: t('pdfViewOutline'),
          icon: <IconPdfOutline size={iconPx('m')} />,
          onPress: () => setOutlineOpen(true),
        },
        {
          id: 'pdfGoToPage',
          label: t('pdfViewGoToPage'),
          icon: <IconPdfGoToPage size={iconPx('m')} />,
          onPress: () => setGoToOpen(true),
        },
        ...(chrome.moreItems ?? []),
      ],
      [t, chrome.moreItems],
    )
    const fitToWidth = useCallback(() => viewerRef.current?.fitToWidth(), [])
    const viewTools = useMemo(
      (): EditorQuickActionItem[] => [
        {
          id: 'fitWidth',
          label: t('fitToWidth'),
          showLabel: true,
          visible: !fitted,
          onPress: fitToWidth,
        },
      ],
      [t, fitToWidth, fitted],
    )

    // the indicator and Go to page count the pages shown, added ones included
    const shownOrder = chrome.pageSlots?.order
    const pageCount = shownOrder?.length ?? model.pages.length
    const shownPage = shownOrder ? Math.max(0, shownOrder.indexOf(currentPage)) : currentPage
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
        onFitToWidth={fitToWidth}
      >
        <div className="m-pdf-stage" data-testid="pdf-stage">
          {model.readOnlyReason !== null && (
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
              onHitsChange={setHits}
              onGoToMatch={goToMatch}
              onClose={() => setSearchOpen(false)}
            />
          )}
          <PdfViewer
            key={`viewer-${modelKey(model)}`}
            ref={viewerRef}
            model={model}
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
            hiddenAnnotIds={chrome.hiddenAnnotIds}
            hideFastScrollbar={chrome.hideFastScrollbar}
            renderPageOverlay={chrome.renderPageOverlay}
            penDirect={mode === 'view' ? chrome.penDirect : undefined}
            penDown={chrome.penDown}
            textSelection={{
              enabled: true,
              modeKey: mode,
              // view mode: a pen held still on text picks it, as a finger does (spec S4)
              pen: mode === 'view',
              onPenHold: mode === 'view' ? chrome.penDirect?.holdResult : undefined,
              ...chrome.textSelection,
              lang,
            }}
            labels={labels}
          />
          {pageCount > 0 && chrome.showDefaultEditToolbar !== false && (
            <PageIndicator
              text={`${shownPage + 1} / ${pageCount}`}
              label={t('pdfViewPageIndicator', { page: shownPage + 1, count: pageCount })}
              onPress={() => setGoToOpen(true)}
              testId="pdf-page-chip"
            />
          )}
          {chrome.stageExtras}
        </div>
        <PdfOutlineSheet
          open={outlineOpen}
          model={model}
          t={t}
          onGoToDest={(dest) => void goToDest(dest)}
          onOpenExternalUrl={handleOpenExternalUrl}
          onClose={() => setOutlineOpen(false)}
        />
        <PdfGoToPageSheet
          open={goToOpen}
          pageCount={pageCount}
          currentPage={shownPage}
          t={t}
          onGo={(index) => viewerRef.current?.scrollToPage(shownOrder?.[index] ?? index)}
          onClose={() => setGoToOpen(false)}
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
