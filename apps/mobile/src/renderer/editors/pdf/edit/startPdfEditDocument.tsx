// The opened PDF as App holds it once editing is possible: the viewer Workspace
// with the edit frame on top, and save / Save As / share / recovery copies from the
// edit session. A save reloads the document from the written bytes; the Workspace
// then shows the new document model in place of the old one, at the same position,
// without remounting the shell or the sheets (they hold back-stack entries).
import { useMemo, useSyncExternalStore } from 'react'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { EditorDocument, EditorHost, EditorWorkspaceProps } from '../../editorKind'
import { createPdfAiRun, type PdfAiEnv } from '../ai/createAiRun'
import { useReadAloud } from '../features/aloud/useReadAloud'
import { usePdfConvert } from '../features/convert/usePdfConvert'
import { useTapeCover } from '../features/ink/tape/useTapeCover'
import { createEditorOcr, usePdfOcr, type OcrReader } from '../ocr'
import type { EditorOcrOptions } from '../ocr/editorOcr'
import { hasVoiceNotes } from '../../voice/released'
import {
  createDocumentListening,
  createDocumentRecorder,
  useListening,
  useRecordingLine,
} from '../features/recording'
import { useFindWriting } from '../features/ink/words/useFindWriting'
import { setDocumentWriting } from '../features/ink/words/writingModel'
import type { PdfUnlockProbe } from '../openTypes'
import {
  createKeptView,
  startPdfDocument,
  type PdfOpenedDocument,
  type PdfViewerHandle,
  type PdfWorkspaceChrome,
  type PdfWorkspaceContext,
} from '../view'
import { createPdfEditSession, type PdfEditSession } from './editSession'
import type { PdfFeatureSet } from './features'
import { bothHidden, joinPdfChrome } from './joinChrome'
import { createPdfLeaving, type PdfLeaving } from './leaving'
import { shownPageSlots } from './shownPages'
import { useTextSize } from '../view/text/useTextSize'
import { createPdfEditExtension } from './usePdfEditChrome'
import { usePdfMarks } from './usePdfMarks'
import type { PendingEdits } from './recovery/pendingEdits'
import type { PdfEngine } from '../engine'

export interface PdfEditDocumentOptions {
  readonly session: MobileDocSession
  readonly unlockProbe: PdfUnlockProbe
  /** The document model was replaced (the kind frees the old one on the next open). */
  readonly onModelReplaced?: (next: PdfOpenedDocument, previous: PdfOpenedDocument) => void
  /** What was pending when the app ended, for a document restored from its recovery copy. */
  readonly pending?: PendingEdits
  /** Feature slots; default the registry (tests pass their own). */
  readonly features?: PdfFeatureSet
  /** Clock of the recovery-copy rules (tests). */
  readonly now?: () => number
  readonly engine?: () => PdfEngine
  /** The AI's check/cross painter (tests: jsdom has no canvas); default the PC painter. */
  readonly aiMarkPainter?: PdfAiEnv['paintMark']
  /** The recognizer of scanned pages and its page picture (tests: jsdom has neither). */
  readonly ocr?: Pick<EditorOcrOptions, 'device' | 'draw' | 'pageInk'>
  /** Optional initial jump target from multi-document search. */
  readonly initialLocation?: DocumentJumpTarget
}

/** The document App holds, plus its edit session (tests and later tasks reach it here). */
export interface PdfEditDocument extends EditorDocument {
  readonly editSession: PdfEditSession
  /** Reads scanned pages when asked. */
  readonly ocr: OcrReader
  /** What is done before the document is left. */
  readonly leaving: PdfLeaving
}

export function startPdfEditDocument(
  host: EditorHost,
  model: PdfOpenedDocument,
  options: PdfEditDocumentOptions,
): PdfEditDocument {
  const keptView = createKeptView()
  const editSession = createPdfEditSession({
    host,
    model,
    session: options.session,
    unlockProbe: options.unlockProbe,
    pending: options.pending,
    now: options.now,
    engine: options.engine,
    onModelReplaced: options.onModelReplaced,
    onPagesMoved: (moved) => keptView.set(moved.view(keptView.get())),
  })
  const editExtension = createPdfEditExtension(editSession, options.features)
  const leaving = createPdfLeaving()
  const recorder = hasVoiceNotes ? createDocumentRecorder(host, editSession) : null
  if (recorder) leaving.add(() => recorder.settle() ?? undefined)
  // bookmarks put while reading are kept without a question; one that fails to be written asks
  leaving.add(() => (editSession.onlyBookmarks() ? editSession.services.saveNow() : undefined))
  setDocumentWriting(editSession.services, host.client)
  const listening = hasVoiceNotes ? createDocumentListening(host, editSession) : null
  // the AI tools scroll the viewer of the mounted Workspace (goto_page and after an edit)
  let viewerHandle: PdfViewerHandle | null = null
  let lang = ''
  const ocr = createEditorOcr({
    host,
    editSession,
    currentPage: () => viewerHandle?.getCurrentPage() ?? keptView.get().anchorPage,
    lang: () => lang,
    ...options.ocr,
  })
  const wantPage = (pageIndex: number) => void ocr.want(pageIndex)
  const useExtension = (ctx: PdfWorkspaceContext): PdfWorkspaceChrome => {
    if (ctx.viewer) viewerHandle = ctx.viewer
    lang = ctx.lang
    const edit = editExtension(ctx)
    const reading = usePdfOcr(ocr, ctx)
    const convert = usePdfConvert(host, editSession, ctx, ocr.start)
    const tape = useTapeCover(editSession, ctx.model)
    const aloud = useReadAloud(host, ctx, reading.wantText, tape)
    const letters = useTextSize(ctx)
    const recording = useRecordingLine(recorder, host.client, ctx)
    const marks = usePdfMarks(editSession, ctx)
    const hearing = useListening(listening, editSession, ctx)
    const findWriting = useFindWriting(editSession, ctx)
    // the rows of [⋯] go in this order: features join in after the last one
    const joined = joinPdfChrome(
      { moreItems: reading.moreItems },
      edit,
      { notice: recording },
      marks,
      {
        notice: reading.notice,
        onSearchMiss: reading.wantAnyText,
        stageExtras: reading.sheet,
        textSelection: { onNoTextAtHold: reading.wantText },
        onNoText: wantPage,
        tape,
      },
      hearing.chrome,
      findWriting,
      convert,
      aloud,
      letters,
    )
    const { listened } = hearing
    const chrome: PdfWorkspaceChrome = listened
      ? {
          ...joined,
          penDirect: undefined,
          hiddenOnPages: joined.hiddenAnnotIds
            ? bothHidden(joined.hiddenAnnotIds, listened)
            : listened,
        }
      : joined
    // pages added while editing show in their place at once (spec S11 "note pages")
    const edits = useSyncExternalStore(editSession.store.subscribe, editSession.store.getSnapshot)
    const documentPages = ctx.model.pages.length
    const { blankPages, order, deleted } = edits
    const pageSlots = useMemo(
      () => shownPageSlots({ blankPages, order, deleted }, documentPages),
      [blankPages, order, deleted, documentPages],
    )
    return pageSlots ? { ...chrome, pageSlots } : chrome
  }
  // one viewer Workspace for every model of the session: a save swaps the document
  // inside it (one Workspace per model remounted the shell and its back layers)
  const viewer = startPdfDocument(host, model, {
    useExtension,
    keptView,
    modelSource: editSession,
    ...(options.initialLocation ? { initialLocation: options.initialLocation } : {}),
  })
  const Workspace = ({ frame, ...props }: EditorWorkspaceProps) => (
    <viewer.Workspace {...props} frame={{ ...frame, onBack: leaving.before(frame.onBack) }} />
  )

  return {
    editSession,
    ocr,
    leaving,
    changesKnown: async () => void (await leaving.run()),
    dispose: () => {
      listening?.close()
      recorder?.dispose()
      ocr.dispose()
      editSession.dispose()
    },
    keepsAiChat: model.lock === null,
    lost: () => editSession.isLost(),
    save: (doc, forceSaveAs) => editSession.save(doc, forceSaveAs),
    share: (doc) => editSession.share(doc),
    exportPdf: (doc, target) => editSession.exportPdf(doc, target),
    writeRecovery: (doc) => editSession.writeRecovery(doc),
    // the AI tools and their strings load only when the AI runs (AI is off by default)
    createAiRun: (ctx) =>
      createPdfAiRun(
        {
          host,
          editSession,
          viewer: () => viewerHandle,
          keptView,
          wantText: (pageIndex) => void ocr.want(pageIndex),
          paintMark: options.aiMarkPainter,
        },
        ctx,
      ),
    Workspace,
  }
}
