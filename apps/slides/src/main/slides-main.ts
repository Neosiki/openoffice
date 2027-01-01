/**
 * GenOffice Slides main process — pptx parsing/render-tree building/edit application/saving all live
 * here (Node side). The renderer only gets plain-data RenderSlide; edit intents are sent back
 * here to apply. Structure mirrors apps/docs: exports embeddable configure/register/start for
 * future shell reuse.
 */
import {
  clipboard,
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  session as electronSession,
  shell,
  webContents,
  WebContentsView,
} from 'electron'
import type { WebContents } from 'electron'
import { execFile } from 'node:child_process'
import { readFile, writeFile, mkdir, open, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { compressOps } from './picture-compress'
import { animationItems } from './anim-targets'
import { cleanupExpiredGeneratedPages } from './generated-page-temp'
import { buildExportImagePaths } from './export-images'
import {
  resolveSlidesSaveAsPick,
  SaveAsImageTargets,
  slidesSaveAsFilters,
  slidesSaveAsSuggestion,
} from './save-as-formats'
import { exportSlidesPdf } from './pdf-export'
import { printSlidesHtml, slidesPrintHtml, slidesPrintJobPdf } from './print-window'
import {
  ensurePrintLayoutIpc,
  imageSaveDialogSpec,
  LABEL_SPEC_FILE_NAME,
  registerPrintLayoutIpc,
} from '@genoffice/electron-utils/print-arranged'
import { setAiProxyRouteResolver } from '@genoffice/ai-provider'
import { shutdownSubscriptionChildren } from '@genoffice/ai-provider/subscription'
import {
  installProxyRoutingDispatcher,
  redactProxyUrl,
  resolveProxyUrlFromEnv,
} from '@genoffice/electron-utils/proxy-dispatcher'
import {
  appMenuLabels,
  configuredAuthorName,
  configuredDefaultSaveDir,
  confirmOverwriteIfConflicted,
  contextMenuLabels,
  createRecoveryStore,
  fetchRemoteImage,
  installContextMenu,
  installNavigationGuard,
  isHeadlessMode,
  isModifiedSince,
  isPathOpenElsewhere,
  recordDiskState,
  safeExternalUrl,
  saveAsSuggestion,
  shouldDeferAutoSave,
  recentFileRecordingEnabled,
  showOpenDialogWithMemory,
  showSaveDialogWithMemory,
  helpMenuTemplate,
  macAppMenuTemplate,
  toggleDevToolsItem,
  installRendererProtocol,
  registerRendererScheme,
  rendererUrl,
  MAX_REMOTE_IMAGE_BYTES,
  isUntitledIdentity,
  newUntitledRecoveryId,
  readBodyCapped,
  sharedPathGrants,
  registerRecoveryEditor,
  resolveRecoveryOnOpen,
  type RecoveryDeleteReason,
  type RecoveryIdentity,
  type RecoveryOpenFileRequest,
  type RecoveryOpenUntitledRequest,
} from '@genoffice/electron-utils'
import {
  animationsOf,
  equationLatex,
  resolveGroupChildId,
  runTxn,
  type Op,
  type OpRecord,
  type OpTarget,
  type TxnRequest,
  type TxnResult,
  mapScriptOps,
} from '@genoffice/pptx-ops'
import { matchesElementRef } from '@genoffice/pptx-engine/identity'
import { buildPagePptx, parsePageSpec } from '@genoffice/pipelines/slides'
import { fillMissingRunFonts, parseFontRoles } from './ai-default-fonts'
import { sniffImageMime } from './media-mime'
import { streamPart } from './media-stream'
import {
  newPasteCascade,
  pageKey,
  pasteShiftPx,
  recordPaste,
  type PasteCascade,
} from './paste-cascade'
import {
  ELEMENT_CLIPBOARD_FORMAT,
  canWriteElementClipboardImage,
  elementClipboardMarkerMatches,
  isElementClipboardToken,
  writeElementClipboardImage,
} from './element-clipboard'
import { familyInfoFor } from '@genoffice/font-metrics'
import { getUiLang, normalizeLang, PRODUCT_NAME, setUiLang } from '@genoffice/i18n'
import { ProjectStore } from '@genoffice/project-store'
import {
  copyElementData,
  findGroupChild,
  getElementLink,
  getSlideLinks,
  getRunLinks,
  readHeaderFooter,
  createBlankPptx,
  setSlideSize,
  setViewSettings,
  copySlide,
  type SlideBundle,
  listSlideLayouts,
  editChartElement,
  getChartElementData,
  listReplaceableFonts,
  materializeSlide,
  patchSlideXml,
  listMasterParts,
  newObject,
  parseMasterPart,
  EMU_PER_PT,
  slideDurableId,
  getSlideNotes,
  getSlideTransition,
  getSlideAdvanceTime,
  getSlideTransitionOptions,
  animTargets,
  mediaCallSpids,
  narrationSpids,
  setSlideAnimations,
  readSlideSoundBytes,
  readSlideTransitionSoundBytes,
  readSlideTransitionSoundXml,
  spokenAltText,
  findGroupMember,
  isSupportedImageExt,
  pageMasterPath,
  pictureEffectBase,
  readThemeScheme,
  elementSpid,
  listEmbeddedFonts,
  openPptx,
  mergeSlideFromPptx,
  extractMergeSlideSource,
  type MergeSlideSource,
  promoteSlideBackground,
  autofitGeneratedTextBoxes,
  parseTheme,
  reparseDeck,
  savePptx,
  commitSaved,
  builtinLayoutInfos,
  ensureBuiltinLayout,
  shouldOfferBuiltinLayouts,
  BUILTIN_LAYOUT_PREFIX,
  getSections,
  normalizeSections,
  type SectionInfo,
  type ElementClipboardItem,
  type OpenedPptx,
  type Paragraph,
  type Part,
  type Slide,
  realDiagramLayout,
  type SlideElement,
  type TableElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import {
  closeFilesOf,
  deckFileHash,
  keepInMemory,
  moveToSaved,
  openPptxFile,
  openRecoveryCopy,
  savePptxToFile,
  writeRecoveryCopy,
  type SavedDeck,
} from '@genoffice/pptx-engine/package-file'
import {
  buildRenderSlide,
  EMU_PER_PX_96,
  imageDpiFromBytes,
  type RenderSlide,
} from '@genoffice/pptx-render'
import { DEFAULT_PICTURE_DPI, pictureFrame, pictureNaturalSize } from './picture-frame'
import { fitNewBox, lastingRefs, refitBoxes } from './refit-boxes'
import { refineComplexWidths, shapedMetricsReady } from './shaped-metrics'
import { cfbKind, isCfbHeader } from './cfb-sniff'
import {
  atomicWriteFile,
  writeJsonAtomic,
  atomicWriteVia,
  withDocumentWriteLock,
} from '@genoffice/electron-utils/atomic-write'
import { noteDocumentMade, noteDocumentWritten } from '@genoffice/electron-utils/document-saved'
import {
  decryptOfficeFile,
  encryptOoxml,
  fileHasCfbHeader,
  isEncryptedOoxml,
  OfficeDecryptError,
  unlockOfficeFile,
  type OfficePasswordAsk,
} from '@genoffice/electron-utils/office-encryption'
import { DocumentPassword } from '@genoffice/electron-utils/document-password'
import { unplayableAudioCodec } from './mp4-audio-sniff'
import { audioFrame, videoFrame, videoSize, type Point, type Size } from './video-size'
import { AUDIO_EXTS, VIDEO_EXTS } from '../shared/media-kinds'
import { baseName } from '../shared/base-name'
import { engineChartKind, isHorizontalBarKind } from '../shared/chart-kinds'
import type {
  AddChartOp,
  AddCommentOp,
  AddElementOp,
  EquationRef,
  InsertEquationOp,
  InsertObjectOp,
  AddImageBytesOp,
  AddInkOp,
  ReplacePictureBytesOp,
  AddMediaBytesOp,
  AddMediaResult,
  AddBlankSlideOp,
  AddSlideOp,
  PasteSlideOp,
  PasteSlideResult,
  CopySlidesOp,
  DeckView,
  DeleteSlidesOp,
  DuplicateSlidesOp,
  MoveSlidesOp,
  SetSlidesHiddenOp,
  RepasteSlideOp,
  AddSlideWithLayoutOp,
  AddSmartArtOp,
  AddTableOp,
  ApplyThemeOp,
  ClipboardContents,
  ElementTarget,
  NativeClipboardOp,
  ReplaceFontOp,
  SlidesApi,
  HeaderFooterOp,
  SetLinkOp,
  CopyElementsOp,
  DeleteCommentOp,
  ResolveCommentOp,
  DeleteElementOp,
  DeleteElementsOp,
  EditBackgroundOp,
  EditFillOp,
  FillSpec,
  GradientFillSpec,
  EditFillImageOp,
  EditStrokeOp,
  StrokeEdit,
  FlipElementOp,
  CompressPicturesOp,
  EditPictureSrcRectOp,
  EditPictureSrcRectsOp,
  FormatPictureOp,
  PictureTargetRef,
  SetAltTextOp,
  SetEffectsOp,
  SetTextEffectsOp,
  GroupElementsOp,
  UngroupElementOp,
  BatchEditTransformOp,
  EditTextOp,
  EditTransformOp,
  EditTransformMultiOp,
  EditConnectorEndpointsOp,
  SetShapeGeometryOp,
  SetElementFontOp,
  SetTextLanguageOp,
  SetElementParagraphFormatOp,
  FindReplaceOp,
  SetSlideLayoutOp,
  SetSlideSizeOp,
  MasterInsertObjectOp,
  PrintSlidesOp,
  EditPictureOpacityOp,
  ExportImagesOp,
  ExportImagesResult,
  SavePictureOp,
  SavePictureResult,
  ExportPdfOp,
  ExportPdfResult,
  OpenResult,
  PasteElementsOp,
  DuplicateElementsOp,
  EditTableCellOp,
  EditChartOp,
  SetTableRowHeightOp,
  SetTableCellAnchorOp,
  TableStructureIpcOp,
  ReorderElementOp,
  SetAdvanceTimesOp,
  SetAnimationsOp,
  SetNotesOp,
  SetSlideHiddenOp,
  SetTransitionOp,
  SetTransitionOptionsOp,
  SetTransitionSoundOp,
  ShowTiming,
  TransitionInfo,
  TransitionSound,
  AddSectionOp,
  RenameSectionOp,
  RemoveSectionOp,
  RemoveSectionSlidesOp,
  MoveSectionOp,
  MoveSlideOp,
  ApplyEditScriptOp,
  ApplyTxnOp,
  ApplyTxnResult,
  AnimationItem,
  ShapeKey,
} from '../shared/ipc'
import { DECK_LINK_PROTOCOLS } from '../shared/run-link'
import { planSlideDuplicates, planSlideMoves } from '../shared/slide-selection'

import { tm, uiLangTag } from './i18n-main'
import { textLanguageEdits } from './text-language'
import { tiffToPng } from './tiff-decode'
import {
  attachedIds,
  editorAttachedIds,
  beginHistoryBatch,
  buildAllRenderSlides,
  buildSlideUpdate,
  carryHistoryForReplacement,
  dialogParent,
  endHistoryBatch,
  adoptDeckFonts,
  deckFontsOf,
  dropFontMetrics,
  getFontMetrics,
  hostWindowFor,
  resetFontMetrics,
  journalOps,
  makeMediaResolver,
  markMetaDirty,
  markSaved,
  playedMedia,
  pushHistory,
  rebuildSlide,
  readSlideMedia,
  rebuildSlideWithReparse,
  registerAiSnapshot,
  restoreAiSnapshot,
  restoreSnapshot,
  stepHistory,
  settleStaleHistoryBatch,
  runtime,
  scheduleDeckBroadcast,
  scheduleHistoryNotify,
  sessionParts,
  setActiveSlidesWebContents,
  sessionDirty,
  sessions,
  openPasswordOf,
  showChrome,
  takeSnapshot,
  windowRefs,
  type OpLogEntry,
  type Session,
} from './session-state'
import { registerAiIpc, registerSlidesOnlyAiIpc } from './ai-ipc'
import { followTemplateSelection, inheritTemplateSelection } from './template-selection-ipc'
import { listPrivateFontFaces, getPrivateFontData, rejectPrivateFaces } from './fonts'
import { listMetafileFonts } from './metafile-fonts'
import { openFailure, openFailureReason } from './open-failure'
import { initFontStore, installLocalFontFiles } from './font-store'
import { initTemplateFonts, registerTemplateFontsIpc } from './template-fonts'
import { registerTemplateCoverIpc } from './template-cover'
import { registerTableIpc } from './table-ipc'
import { registerMasterIpc } from './master-ipc'
import { paneComments, registerAccessibilityIpc } from './accessibility-ipc'
import { registerObjectsIpc } from './objects-ipc'
import { comparedParts, endCompare, registerCompareIpc } from './compare-ipc'
import { clipboardHtml, registerPasteIpc } from './paste-ipc'
import { registerSmartArtIpc } from './smartart-ipc'
import { registerShowIpc } from './show-ipc'
import { registerScreenshotIpc } from './screenshot-ipc'
import { memberPlace, registerActionsIpc } from './actions-ipc'
import { registerVideoExportIpc } from './video-export'
import { AV_MIME, hiddenMediaIds, registerMediaIpc } from './media-ipc'
import { registerModel3dIpc } from './model3d-ipc'
import { registerThemeColorsIpc } from './theme-colors-ipc'
import { registerViewIpc } from './view-ipc'

/** One slide, copied from any deck open in this process, waiting to be pasted into another. */
let slideClipboard: { bundles: SlideBundle[]; pngs?: string[] } | null = null

/** The immediately preceding slide paste per webContents, so the paste-options floater can redo it with another mode. */
const lastSlidePaste = new Map<number, { afterIndex: number; undoLen: number; changed: number[] }>()

// Generated single-page pptx: marker strings travel in pageMarkers slots; only paths issued
// by slides:local-page-generate are readable (the renderer can't point the reader at arbitrary files)
const CLOUD_PAGE_PREFIX = 'cloudpptx:'
const issuedCloudPages = new Set<string>()
import { isSlidesScreenRecordingSource } from './display-media-gate'
import { registerPresenterIpc } from './presenter-show'
import { registerAttachmentIpc } from './attachments-ipc'
import { registerGenerateHandoffIpc } from './generate-handoff-ipc'
import { registerSlidesTemplateBytesIpc } from './template-bytes'
import { openSlidesSeed } from './seed-deck'
import { queueSlidesSeedFor } from './seed-queue'

export {
  configureSlidesRuntime,
  setActiveSlidesWebContents,
  setSlidesShellWindow,
  setSlidesHostWindowHook,
  setSlidesShowBleed,
} from './session-state'

/** IPC gradient → engine stop list (full stop list wins over the two-color from/to form). */
const gradientStops = (g: GradientFillSpec['gradient']): Array<{ pos: number; color: string }> =>
  g.stops?.length
    ? g.stops
    : [
        { pos: 0, color: g.from },
        { pos: 1, color: g.to },
      ]

/** IPC gradient → path kind (radial is a legacy alias for circle; undefined = linear). */
const gradientPathKind = (
  g: GradientFillSpec['gradient'],
): 'circle' | 'rect' | 'shape' | undefined => g.path ?? (g.radial ? 'circle' : undefined)

/** IPC gradient focus point → <a:fillToRect> insets (undefined when unspecified). */
const gradientFillTo = (
  g: GradientFillSpec['gradient'],
): { l: number; t: number; r: number; b: number } | undefined =>
  g.center ? { l: g.center.x, t: g.center.y, r: 1 - g.center.x, b: 1 - g.center.y } : undefined

/** IPC fill → the `fill` of a setFill op */
function fillPatch(fill: FillSpec): unknown {
  if (typeof fill === 'string' || 'alpha' in fill || 'pattern' in fill) return fill
  if ('scheme' in fill) {
    const { hex: _shown, ...scheme } = fill
    return scheme
  }
  const { gradient } = fill
  const path = gradientPathKind(gradient)
  const fillTo = path && gradientFillTo(gradient)
  return {
    stops: gradientStops(gradient),
    ...(path
      ? { path, ...(fillTo ? { fillTo } : {}) }
      : { angle: Math.round((gradient.angleDeg ?? 0) * 60000) }),
  }
}

export { registerAiIpc } from './ai-ipc'

/** standalone: path queued before window creation (argv/open-file) */
let pendingOpenPath: string | null = null
/** tab mode: each view queues its own path; the renderer consumes it after mounting */
const pendingByWc = new Map<number, string>()
/**
 * Renderer freeze watchdog: the freeze is sporadic and has never
 * reproduced under instrumentation, so when it does happen, capture the
 * discriminating evidence (per-process CPU/RSS, GPU feature state, and on
 * macOS native thread stacks of the renderer/GPU processes) and give
 * the user a way out. Reload restores from the main-side session, and the
 * 30s recovery draft bounds the loss for a force-quit instead.
 */
const freezeDialogOpen = new Set<number>()

async function handleRendererFreeze(wc: WebContents): Promise<void> {
  const ts = Date.now()
  try {
    const appMetrics = app.getAppMetrics()
    const diagnostics = {
      at: new Date().toISOString(),
      webContentsId: wc.id,
      sessionPath: sessions.get(wc.id)?.path ?? null,
      dirty: slidesIsDirty(wc.id),
      appMetrics,
      gpuFeatureStatus: app.getGPUFeatureStatus(),
    }
    await writeFile(
      join(app.getPath('userData'), `freeze-diagnostics-${ts}.json`),
      JSON.stringify(diagnostics, null, 2),
    )
    // macOS: native thread stacks of the renderer + GPU processes, taken from
    // outside the frozen event loop (task_for_pid based, so it works even when
    // a CDP attach suppresses the hang monitor and Runtime.evaluate is stuck).
    // This is the discriminating evidence for the freeze: a renderer main thread
    // parked in gpu::CommandBufferProxyImpl::WaitFor* confirms the GPU
    // command-buffer-wait hypothesis. Best effort — `sample` is denied for
    // hardened-runtime builds without the get-task-allow entitlement.
    if (process.platform === 'darwin') {
      const gpuPid = appMetrics.find((m) => m.type === 'GPU')?.pid
      const targets: Array<[string, number | undefined]> = [
        ['renderer', wc.getOSProcessId()],
        ['gpu', gpuPid],
      ]
      for (const [label, pid] of targets) {
        if (!pid) continue
        const out = join(app.getPath('userData'), `freeze-stacks-${ts}-${label}-${pid}.txt`)
        // Fire and forget: sampling runs for ~3s and must not delay the dialog
        execFile('/usr/bin/sample', [String(pid), '3', '-file', out], () => {})
      }
    }
  } catch {
    /* diagnostics must never make the freeze worse */
  }
  if (freezeDialogOpen.has(wc.id)) return
  freezeDialogOpen.add(wc.id)
  try {
    const parent = hostWindowFor(wc)
    const options = {
      type: 'warning' as const,
      message: tm('freezeTitle'),
      detail: tm('freezeBody'),
      buttons: [tm('freezeWait'), tm('freezeReload')],
      defaultId: 0,
      cancelId: 0,
    }
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options)
    if (response === 1 && !wc.isDestroyed()) {
      wc.forcefullyCrashRenderer()
      wc.reload()
    }
  } finally {
    freezeDialogOpen.delete(wc.id)
  }
}

function trackSlidesWebContents(wc: WebContents): void {
  windowRefs.activeWebContents = wc
  wc.on('unresponsive', () => void handleRendererFreeze(wc))
  // The AI panel opens links via window.open; route them to the system
  // browser instead of spawning an in-app window with remote content.
  wc.setWindowOpenHandler(({ url }) => {
    const target = safeExternalUrl(url)
    if (target) void shell.openExternal(target)
    return { action: 'deny' }
  })
  wc.once('destroyed', () => {
    releaseSlidesRecovery(wc.id)
    showDeck(wc.id, undefined)
    pendingByWc.delete(wc.id)
    lastSlidePaste.delete(wc.id)
    closeSaveWaiters.get(wc.id)?.(false)
    closeSaveWaiters.delete(wc.id)
    autoSavePrefByWc.delete(wc.id)
    saveAsImageTargets.forget(wc.id)
    if (windowRefs.activeWebContents === wc) windowRefs.activeWebContents = null
  })
}

/** Save As › PNG names the dialog returned, accepted once by the image export */
const saveAsImageTargets = new SaveAsImageTargets()

// ── In-app element clipboard (app-wide, so elements copied in one deck paste into any other open deck; the cascade decides the paste offset) ─
let elementClipboard: {
  items: ElementClipboardItem[]
  cascade: PasteCascade
  token: string
  senderId: number
} | null = null

/** Every part of what was copied */
function copiedParts(): Set<Part> {
  const bundles = slideClipboard?.bundles ?? []
  const chains = bundles.flatMap(({ chain }) => (chain ? [chain] : []))
  const copied = [...bundles, ...chains, ...(elementClipboard?.items ?? [])]
  return new Set(copied.flatMap(({ parts }) => Object.values(parts ?? {})))
}

/** Every part that an open deck or what was copied still needs */
function keptParts(): Set<Part> {
  const kept = copiedParts()
  for (const part of comparedParts()) kept.add(part)
  for (const session of new Set(sessions.values()))
    for (const part of sessionParts(session)) kept.add(part)
  return kept
}

/** The view shows this deck from now on, or none. The file of a large one is open all the time. */
function showDeck(wcId: number, session: Session | undefined): void {
  const before = sessions.get(wcId)
  if (session) sessions.set(wcId, session)
  else sessions.delete(wcId)
  if (before === session) return
  endCompare(wcId)
  if (before) closeFilesOf(sessionParts(before), keptParts())
}

/** Another part of the app is about to replace this file, which Windows refuses while a deck has
 *  it open. The decks shown keep what they still need of it in memory. */
export function letGoOfDeckFile(path: string): void {
  keepInMemory(path, keptParts())
}

/** What was copied before may have been the last to need the file of a deck. */
function copy(change: () => void): void {
  const before = copiedParts()
  change()
  closeFilesOf(before, keptParts())
}

/** What the disk has of a deck. A deck is told by the directory of its package, not read for it. */
const deckDiskState = (path: string, hash?: string) => recordDiskState(path, hash, deckFileHash)

/** Shell hook: a view opened a file (including ⌘O inside a tab) — used to update tab titles and de-duplicate paths */
type DeckFileHook = (wc: WebContents, path: string, how: 'opened' | 'saved') => void
let slidesOpenedHook: DeckFileHook | null = null
export function setSlidesOpenedHook(fn: DeckFileHook | null): void {
  slidesOpenedHook = fn
}

/**
 * Shell hook: a legacy .ppt picked inside a tab opens as a converted copy in a
 * new tab of its own (the shell converts it); without the hook the tab
 * explains that it cannot open the file.
 */
let slidesLegacyOpenHook: ((path: string) => void) | null = null
export function setSlidesLegacyOpenHook(fn: ((path: string) => void) | null): void {
  slidesLegacyOpenHook = fn
}

/** a .ppt the shell takes over; true when it did */
function handOffLegacyPpt(path: string): boolean {
  if (!slidesLegacyOpenHook || !/\.ppt$/i.test(path)) return false
  slidesLegacyOpenHook(path)
  return true
}

/** Detached editor windows (createSlidesWindow), keyed by webContents id — their titles are owned here */
const standaloneWindows = new Map<number, BrowserWindow>()

/**
 * A shared session's path changed (Save As): sync every attached surface — the
 * shell tab title/path of tab-hosted windows (via the opened hook; a no-op for
 * non-tab webContents) and the window title of detached editors. Without this a
 * Save As from a detached window left the shell tab on the old path, breaking
 * open-by-path dedupe.
 */
function syncAttachedPaths(session: Session, path: string): void {
  for (const id of attachedIds(session)) {
    const wc = webContents.fromId(id)
    if (!wc || wc.isDestroyed()) continue
    slidesOpenedHook?.(wc, path, 'saved')
    // Peer renderers keep the path in React state (Save As defaults, path-keyed
    // guides); the saver also gets it from its own IPC result — idempotent
    wc.send('slides:renamed', path)
    const win = standaloneWindows.get(id)
    if (win && !win.isDestroyed()) win.setTitle(basename(path))
  }
}

/**
 * MCP save: write a visible session's deck to an explicit path with no dialogs
 * — the slides:save-as pipeline minus the dialog. Overwrite policy is the
 * caller's (the MCP tool layer guards clobbering); this commits the save side
 * effects: session path, recents, attached-surface titles, dirty-flag reset.
 */
export async function saveSessionDeckTo(session: Session, filePath: string): Promise<void> {
  // the caller supplies an arbitrary absolute path, so its parent may not exist
  // yet (the dialog-driven paths always land in an existing folder)
  await mkdir(dirname(filePath), { recursive: true })
  const metaRevAtSave = session.metaRev ?? 0
  const previousPath = session.path
  await writeDeckFile(session, filePath)
  followTemplateSelection(session, session.path, filePath)
  session.path = filePath
  session.diskState = (await deckDiskState(filePath)) ?? undefined
  await pushRecent(filePath)
  syncAttachedPaths(session, filePath)
  commitSaved(session.opened)
  markSaved(session, metaRevAtSave)
  // mirror slides:save-as: the saved deck's recovery copies are gone — only
  // now that the deck reads as saved, so a copy written during the steps
  // above (it still looked unsaved) goes too
  recoveryCopiesSaved(session, previousPath)
  // every window of the deck shows the same document; one of them stands for it
  const [webContentsId] = attachedIds(session)
  if (webContentsId !== undefined) {
    noteDocumentWritten({ path: session.path, webContentsId, auto: false })
  }
}

const RECENT_PATH = () => join(app.getPath('userData'), 'slides-recent.json')
let recentWrite = Promise.resolve()

function updateRecentFiles(update: () => void | Promise<void>): Promise<void> {
  const done = recentWrite.then(update)
  recentWrite = done.catch(() => undefined)
  return done
}

/** Settings → General author name, falling back to the OS account */
function commentAuthorName(): string {
  return configuredAuthorName(app)
}

async function readRecent(): Promise<string[]> {
  if (!recentFileRecordingEnabled()) return []
  try {
    const raw = await readFile(RECENT_PATH(), 'utf8')
    if (!recentFileRecordingEnabled()) return []
    return (JSON.parse(raw) as string[]).filter((p) => existsSync(p))
  } catch {
    return []
  }
}

/** the raw recent list, for the shell's folder bookkeeping (no existence filter) */
export function readSlidesRecentFiles(): string[] {
  if (!recentFileRecordingEnabled()) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(RECENT_PATH(), 'utf8'))
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : []
  } catch {
    return []
  }
}

async function pushRecent(path: string): Promise<void> {
  // A headless export is not a document the user opened.
  if (isHeadlessMode() || !recentFileRecordingEnabled()) return
  await updateRecentFiles(async () => {
    const cur = await readRecent()
    if (!recentFileRecordingEnabled()) return
    const next = [path, ...cur.filter((p) => p !== path)].slice(0, 10)
    await writeFile(RECENT_PATH(), JSON.stringify(next), 'utf8')
  }).catch(() => undefined)
}

export function clearSlidesRecentFiles(): Promise<void> {
  return updateRecentFiles(() => writeJsonAtomic(RECENT_PATH(), []))
}

/** File renamed externally (shell Home list rename): swap the old path in the recent list for the new one (keeping its position). */
export async function replaceSlidesRecentFile(oldPath: string, newPath: string): Promise<void> {
  if (!recentFileRecordingEnabled()) return
  await updateRecentFiles(async () => {
    // Do not use readRecent(): it filters out old paths that no longer exist, so the map would miss
    const raw = await readFile(RECENT_PATH(), 'utf8')
    if (!recentFileRecordingEnabled()) return
    const cur = JSON.parse(raw) as string[]
    await writeFile(
      RECENT_PATH(),
      JSON.stringify(cur.map((p) => (p === oldPath ? newPath : p))),
      'utf8',
    )
  }).catch(() => undefined)
}

/** Shell notification: an open view's file was renamed — sync the session path (subsequent
 *  saves write the new file) and push to the renderer to update the editor title bar. */
export function slidesFileRenamed(wc: WebContents, oldPath: string, newPath: string): void {
  const session = sessions.get(wc.id)
  if (session && session.path === oldPath) session.path = newPath
  wc.send('slides:renamed', newPath)
}

// ── Crash recovery: dirty decks write a recovery copy through the shared store every 30s ──
//
// Copies live in <userData>/slides-autosave (sha1 of the path + .pptx, as
// earlier versions named them; untitled decks under untitled/), never next to
// the deck or in the Documents folder. They hold what a save would write at
// that moment, re-encrypted for a password deck. Deleted on save ('saved'),
// on Don't Save or an MCP close without saving ('dontSave'), and when a view
// closes clean ('closedClean', which the store refuses while the app is ending).
const recoveryStore = createRecoveryStore({ userDataDir: () => app.getPath('userData') })

/** a deck file's recovery identity */
const fileRecoveryId = (filePath: string): RecoveryIdentity => ({ kind: 'slides', filePath })

/** where a session's copy goes: its file's slot, else its own untitled slot (made on first use) */
function recoveryIdentityOf(session: Session): RecoveryIdentity {
  if (session.path) return fileRecoveryId(session.path)
  return (session.recoveryId ??= {
    kind: 'slides',
    untitledId: newUntitledRecoveryId(),
    ext: '.pptx',
  })
}

/**
 * The untitled deck copy this view writes, if any (the shell's session record,
 * and reopening an untitled tab whose renderer crashed). Null for a deck with
 * a file, and for an untitled deck that has no copy slot yet — asking never
 * makes one.
 */
export function slidesRecoveryIdentity(webContentsId: number): RecoveryIdentity | null {
  const session = sessions.get(webContentsId)
  if (!session || session.path || !session.recoveryId) return null
  return isUntitledIdentity(session.recoveryId) ? session.recoveryId : null
}

/** the launch list's name for an untitled deck: its suggested first-save name, else the untitled label */
function untitledRecoveryTitle(session: Session): string {
  const named = session.firstSaveName ? basename(session.firstSaveName).replace(/\.pptx$/i, '') : ''
  return named || tm('untitledDeck')
}

/**
 * What a copy was taken of: every committed edit journals an op or bumps the
 * notes/comments counter, and undo/redo swap the history stacks' tops. Equal
 * marks mean the copy on disk already holds the deck.
 */
type CopyMark = readonly unknown[]
const contentMark = (session: Session): CopyMark => [
  session.opSeq ?? 0,
  session.metaRev ?? 0,
  session.metaDirty ?? false,
  session.undoStack.length,
  session.undoStack.at(-1),
  session.redoStack.length,
  session.redoStack.at(-1),
  session.opened.deck.slides.length,
]
const sameMark = (a: CopyMark, b: CopyMark) =>
  a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
/** decks whose copy this process wrote (or restored from), with what that copy holds */
const copyMarks = new WeakMap<Session, CopyMark>()

/**
 * Ticks to skip after a failed recovery copy, per copy slot. Retrying every
 * 30s just repeats an expensive failure, but disabling the safety net for the
 * rest of the session was worse: on a heavy deck one slow serialization used
 * to remove crash recovery permanently and silently. Back off instead, and
 * keep the skip count so a deck that always fails only pays for it every ~5
 * minutes.
 */
const autosaveBackoff = new Map<string, number>()
const AUTOSAVE_BACKOFF_TICKS = 10

/** the session still belongs to an open view */
function sessionIsOpen(session: Session): boolean {
  for (const open of sessions.values()) if (open === session) return true
  return false
}

async function writeSessionCopy(session: Session, ignoreBackoff: boolean): Promise<void> {
  const mark = contentMark(session)
  // checked right before the ticket, with no await in between: a deck whose
  // view went away since the pass began is not written, nor one whose changes
  // were thrown away (Don't Save, an MCP close without saving). A pass
  // snapshots the open decks and writes them one by one, so a deck discarded
  // while an earlier one was still serializing would otherwise get a fresh
  // copy after its delete. The store keeps such a deck blocked until the
  // window close is cancelled (the tab stays open: copies resume at the next
  // pass) or the deck is opened again; asking it first spares the serializing.
  if (!sessionIsOpen(session) || protectionWrites.has(session)) return
  const passwordState = session.openPassword
  const password = passwordState?.snapshot(false).password ?? null
  if (password === null && passwordState?.status.willProtect) return
  if (
    session.path &&
    password === null &&
    (await fileHasCfbHeader(session.path).catch(() => false))
  )
    return
  if (
    !sessionIsOpen(session) ||
    protectionWrites.has(session) ||
    (password === null && session.openPassword?.status.willProtect)
  )
    return
  const identity = recoveryIdentityOf(session)
  if (recoveryStore.isDiscarded(identity)) return
  const key = recoveryStore.copyPath(identity)
  const skip = autosaveBackoff.get(key) ?? 0
  if (skip > 0 && !ignoreBackoff) {
    autosaveBackoff.set(key, skip - 1)
    return
  }
  const last = copyMarks.get(session)
  if (last && sameMark(last, mark) && recoveryStore.copyInfo(identity)) return
  // the ticket comes before serializing: a save or Don't Save that lands
  // meanwhile wins, and this copy is dropped instead of reviving the slot
  const ticket = recoveryStore.beginWrite(identity)
  const options = {
    ticket,
    ...('untitledId' in identity ? { title: untitledRecoveryTitle(session) } : {}),
  }
  try {
    // a plain deck streams to a temp file in the copy folder, as a save does,
    // instead of assembling the whole package in memory every 30s, and leaves
    // out the pictures and films that a large deck still has in its own file;
    // a password deck has to be encrypted as one buffer (its plaintext never
    // hits the disk)
    const result =
      password === null
        ? await recoveryStore.writeCopyStreamed(
            identity,
            (tempPath) => writeRecoveryCopy(session.opened, tempPath, session.path || undefined),
            options,
          )
        : await recoveryStore.writeCopy(
            identity,
            deckFileBytes(await savePptx(session.opened), password),
            options,
          )
    autosaveBackoff.delete(key)
    if (result === 'written') copyMarks.set(session, mark)
  } catch (error) {
    autosaveBackoff.set(key, AUTOSAVE_BACKOFF_TICKS)
    console.warn('[slides] recovery copy failed, retrying in ~5 min:', error)
  }
}

async function writeDirtyCopies(ignoreBackoff: boolean): Promise<void> {
  const seen = new Set<Session>() // aliased entries share the session; copy it once
  for (const session of [...sessions.values()]) {
    if (seen.has(session)) continue
    seen.add(session)
    if (session.masterEdit || !sessionDirty(session)) continue
    await writeSessionCopy(session, ignoreBackoff)
  }
}

let recoveryPass: Promise<void> | null = null

/**
 * One recovery pass over every open deck (the 30-second tick). With
 * `ignoreBackoff` (the OS is ending the session) decks in backoff are tried
 * too. Passes never overlap: a call waits for the running one.
 */
export async function runSlidesRecoveryPass(ignoreBackoff = false): Promise<void> {
  while (recoveryPass) await recoveryPass
  const pass = writeDirtyCopies(ignoreBackoff)
  recoveryPass = pass
  try {
    await pass
  } finally {
    if (recoveryPass === pass) recoveryPass = null
  }
}

setInterval(() => {
  if (!recoveryPass) void runSlidesRecoveryPass()
}, 30_000)

/** delete every copy the session's document has (its file slot and its untitled slot) */
function deleteSessionCopies(session: Session, reason: RecoveryDeleteReason): void {
  // 'dontSave' also blocks the deck's copies in the store (see writeSessionCopy)
  let refused = false
  if (session.path) {
    const identity = fileRecoveryId(session.path)
    refused = recoveryStore.deleteCopy(identity, reason) === 'refused'
    autosaveBackoff.delete(recoveryStore.copyPath(identity))
  }
  if (session.recoveryId) {
    refused = recoveryStore.deleteCopy(session.recoveryId, reason) === 'refused' || refused
    autosaveBackoff.delete(recoveryStore.copyPath(session.recoveryId))
  }
  if (!refused) copyMarks.delete(session)
}

/**
 * A save of the session succeeded (to `session.path`): the copies of what it
 * was before (the old path after Save As, its untitled slot) and of the saved
 * path are gone. A copy write still in flight is dropped by the store.
 */
function recoveryCopiesSaved(session: Session, previousPath: string): void {
  if (previousPath && previousPath !== session.path) {
    const previous = fileRecoveryId(previousPath)
    recoveryStore.deleteCopy(previous, 'saved')
    autosaveBackoff.delete(recoveryStore.copyPath(previous))
  }
  deleteSessionCopies(session, 'saved')
  if (session.path) delete session.recoveryId
}

/**
 * A view is going away. A deck no other view shows that closes clean drops
 * the copy it wrote ('closedClean': refused while the app is ending, so a
 * shutdown never removes the copy just written); a deck with unsaved changes
 * keeps its copy for the next launch.
 */
export function releaseSlidesRecovery(webContentsId: number): void {
  const session = sessions.get(webContentsId)
  if (!session || sessionDirty(session)) return
  for (const [id, other] of sessions) if (id !== webContentsId && other === session) return
  if (!copyMarks.has(session) && !session.recoveryId) return
  deleteSessionCopies(session, 'closedClean')
}

// ── Close guard (aligned with sheets/pdf): dirty sessions prompt Save/Don't Save/Cancel before closing a tab/window ──
const closeSaveWaiters = new Map<number, (ok: boolean) => void>()
/** Autosave toggle mirrored from the renderer: files with it on save silently on close and proceed, no dialog */
const autoSavePrefByWc = new Map<number, boolean>()

ipcMain.on('slides:autosave-pref', (event, on: unknown) => {
  autoSavePrefByWc.set(event.sender.id, on === true)
})

ipcMain.on('slides:close-save-result', (event, ok: unknown) => {
  const waiter = closeSaveWaiters.get(event.sender.id)
  if (!waiter) return
  closeSaveWaiters.delete(event.sender.id)
  waiter(ok === true)
})

/** Ask the renderer to run the full save flow and await the result (failure/timeout = false). */
function requestRendererSave(contents: WebContents): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      closeSaveWaiters.delete(contents.id)
      resolve(false)
    }, 120_000)
    closeSaveWaiters.set(contents.id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    contents.send('slides:close-save-request')
  })
}

export function slidesIsDirty(webContentsId: number): boolean {
  const session = sessions.get(webContentsId)
  return !!session && (session.openPassword?.status.pending === true || sessionDirty(session))
}

/**
 * Close guard for the slides renderer: true means proceed with closing.
 * Clean -> true; with changes -> Save/Don't Save/Cancel. Choosing Save asks the renderer to run
 * the existing save flow (flushNotes + adoptSavedSlides + Save As dialog for untitled) and
 * awaits the result; on failure/timeout stay open.
 */
export async function requestSlidesClose(
  contents: WebContents,
  parent?: BrowserWindow | null,
): Promise<boolean> {
  if (!slidesIsDirty(contents.id) || contents.isDestroyed()) return true
  // A shared session stays alive in another EDITOR window; this window can leave
  // without a save prompt — the changes are not being discarded. View-only
  // attachments (presenter audience) don't count: they cannot save.
  const shared = sessions.get(contents.id)
  if (shared && editorAttachedIds(shared).length > 1) return true
  // Autosave on and a path exists: save silently and proceed without bothering the user; only a failed save falls through to the dialog
  if (autoSavePrefByWc.get(contents.id) && shared?.path && !shared.openPassword?.status.pending) {
    if (await requestRendererSave(contents)) return true
  }
  const options = {
    type: 'warning' as const,
    message: tm('closeUnsavedMsg'),
    detail: tm('closeUnsavedDetail'),
    buttons: [tm('menuSave'), tm('btnDontSave'), tm('btnCancel')],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  }
  const { response } =
    parent && !parent.isDestroyed()
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options)
  if (response === 2) return false
  if (response === 1) {
    // The user discarded the changes: the copy goes too ('dontSave' is carried
    // out even while the app is ending), so the next open does not offer them
    const session = sessions.get(contents.id)
    if (session) deleteSessionCopies(session, 'dontSave')
    return true
  }
  return requestRendererSave(contents)
}

/**
 * Drop a session's crash-recovery copies without saving — the dialog-free
 * counterpart of answering "Don't Save" in `requestSlidesClose`, for the MCP
 * `open_documents` discard path (which must not raise a prompt the user did not
 * start). Without this the copy survives, and the next open offers to restore
 * edits the caller explicitly discarded.
 */
export function discardSlidesRecovery(contents: WebContents): void {
  const session = sessions.get(contents.id)
  if (session) deleteSessionCopies(session, 'dontSave')
}

/** the shell's answer for a restored tab's file, taken by that view's next open of the path */
const openDecisionByWc = new Map<number, RecoveryOpenFileRequest>()
/** untitled copies being read for a view; its pending open waits for them */
const pendingUntitledCopyByWc = new Map<number, Promise<void>>()

/**
 * The recovery copy to open instead of `path`, or null for the original. A copy
 * whose question is open is asked about first (the shared per-file prompt:
 * the deck's name, Esc restores, a line when the file is newer); "restore"
 * chosen in the launch list, or the shell's decision for a restored tab,
 * opens without asking. A restored deck keeps `path` as its save target and
 * opens unsaved; only a save writes the original. A headless export never
 * asks and opens the file.
 */
async function chosenRecoveryCopy(
  wcId: number,
  path: string,
  password?: string,
): Promise<Buffer | null> {
  if (isHeadlessMode()) return null
  const identity = fileRecoveryId(path)
  const forced = openDecisionByWc.get(wcId)
  const decided = forced !== undefined && resolve(forced.filePath) === resolve(path)
  if (decided) openDecisionByWc.delete(wcId)
  let copy: Buffer | null = null
  if (decided) {
    if (forced.decision === 'original') return null
    copy = await recoveryStore.readCopy(identity)
    if (copy) recoveryStore.markCopyLoaded(identity)
  } else {
    const answer = await resolveRecoveryOnOpen({
      store: recoveryStore,
      identity,
      dialog,
      parent: dialogParent() ?? null,
      lang: getUiLang(),
    })
    if (answer.action === 'restore') copy = answer.bytes
  }
  // an encrypted deck's copy is encrypted with the same password (a copy the
  // current password cannot open is left alone, not opened)
  if (copy && isEncryptedOoxml(copy)) {
    if (password === undefined) return copyNotOpened(identity, null)
    try {
      return await decryptOfficeFile(copy, password)
    } catch {
      return copyNotOpened(identity, null)
    }
  }
  return copy
}

/** Opens a recovery copy. The pictures and films of a large deck are not in it but in the deck. */
async function openDeckCopy(copy: Buffer, deck?: string): Promise<OpenedPptx> {
  const { opened, missing } = await openRecoveryCopy(copy, deck)
  if (missing) {
    const parent = dialogParent()
    const options = {
      type: 'warning' as const,
      buttons: [tm('legacyPptOk')],
      message: tm('copyPartsMissingTitle'),
      detail: tm('copyPartsMissingBody', { n: missing }),
    }
    void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options))
  }
  return opened
}

/**
 * A copy chosen for restoring could not be opened and the deck opens from
 * its file instead. Choosing it marked the copy loaded (undecided), yet no
 * tab holds it: undecided it would make every later quit look abnormal. It
 * waits for the next launch list or open as "later" instead.
 */
function copyNotOpened<T>(identity: RecoveryIdentity, result: T): T {
  recoveryStore.setCopyState(identity, 'later')
  return result
}

/**
 * Read an untitled copy (or a file copy whose original is missing) and queue
 * it as the view's new unsaved deck: its first save asks where (suggesting
 * the original path when there was one), and later copies go to the same
 * slot. An encrypted copy asks for its password and stays encrypted.
 */
async function queueUntitledCopy(
  contents: WebContents,
  request: RecoveryOpenUntitledRequest,
): Promise<void> {
  const bytes = await recoveryStore.readCopy(request.copy)
  if (!bytes || contents.isDestroyed()) return
  let deck = new Uint8Array(bytes)
  let password: string | undefined
  if (isEncryptedOoxml(bytes)) {
    const prompt = passwordPromptFactory?.(hostWindowFor(contents), request.title)
    try {
      const unlocked = await unlockOfficeFile(
        bytes,
        prompt?.ask ??
          (() =>
            Promise.reject(new OfficeDecryptError('unsupported', 'no password prompt available'))),
      )
      if (!unlocked) return
      deck = new Uint8Array(unlocked.bytes)
      password = unlocked.password
    } catch {
      return
    } finally {
      prompt?.close()
    }
  }
  if (contents.isDestroyed()) return
  const title = request.title.replace(/\.pptx$/i, '')
  // a file copy whose original is missing becomes this untitled deck's own:
  // the shell sees an untitled slot for the tab, later copies go there, and
  // the copy keeps the original path for the first Save As after a new crash
  let recoveryId = request.copy
  if (!isUntitledIdentity(recoveryId)) {
    const adopted = recoveryStore.adoptUntitledCopy('slides', recoveryStore.copyPath(recoveryId), {
      title: title || tm('untitledDeck'),
      ext: '.pptx',
      state: 'undecided',
      originalPath: request.saveAsDefaultPath ?? recoveryId.filePath,
    })
    if (!adopted) return
    recoveryId = adopted
  }
  queueSlidesSeedFor(contents, deck, {
    askPathOnFirstSave: true,
    suggestedName: request.saveAsDefaultPath ?? `${title || tm('untitledDeck')}.pptx`,
    recoveryId,
    recoveredFrom: request.saveAsDefaultPath,
    password,
  })
}

/**
 * PowerPoint's side of the crash-recovery contract (see RecoveryEditorContract),
 * registered when this module loads so the shell finds it before any slides
 * view exists.
 */
registerRecoveryEditor({
  kind: 'slides',
  writeCopiesNow: () => runSlidesRecoveryPass(true).catch(() => {}),
  openFileWithDecision(contents, request) {
    if (contents.isDestroyed()) return
    const id = contents.id
    openDecisionByWc.set(id, request)
    pendingByWc.set(id, request.filePath)
    contents.once('destroyed', () => openDecisionByWc.delete(id))
  },
  openUntitledCopy(contents, request) {
    if (contents.isDestroyed()) return
    const id = contents.id
    const pending = queueUntitledCopy(contents, request).catch((error: unknown) => {
      console.warn('[slides] could not open a recovery copy:', error)
    })
    pendingUntitledCopyByWc.set(id, pending)
    void pending.finally(() => {
      if (pendingUntitledCopyByWc.get(id) === pending) pendingUntitledCopyByWc.delete(id)
    })
    return pending
  },
  // a password deck's copy keeps the password, so every deck can have one
  isUnprotectable: () => false,
})

/** One password prompt for a file: `ask` is one attempt, `close` ends the prompt. */
export interface SlidesPasswordPrompt {
  ask: OfficePasswordAsk
  close: () => void
}

/** shell hook: the open-password prompt for encrypted decks (none in standalone) */
let passwordPromptFactory:
  ((parent: BrowserWindow | undefined, fileName: string) => SlidesPasswordPrompt) | null = null
export function setSlidesPasswordPrompt(
  fn: ((parent: BrowserWindow | undefined, fileName: string) => SlidesPasswordPrompt) | null,
): void {
  passwordPromptFactory = fn
}

/** A password-protected deck the user unlocked: its plain package and open password. */
interface UnlockedDeck {
  bytes: Uint8Array
  password: string
}

/**
 * .ppt (97-2003 binary compound document) is unsupported: show an actionable message instead of a parse error.
 * Detection uses the magic number rather than the extension -- a binary ppt with a renamed suffix is caught too. A CFB containing an
 * EncryptedPackage stream is a password-protected pptx: ask for its password and hand back the decrypted package.
 * Resolves 'plain' for an ordinary pptx and 'rejected' when the file will not open (the user was told why, or cancelled the prompt).
 */
async function preparePptxOpen(path: string): Promise<'plain' | 'rejected' | UnlockedDeck> {
  let head: Buffer
  try {
    const fh = await open(path, 'r')
    try {
      head = Buffer.alloc(8)
      await fh.read(head, 0, 8, 0)
    } finally {
      await fh.close()
    }
  } catch {
    return 'plain'
  }
  if (!isCfbHeader(head)) return 'plain'
  let bytes: Buffer | null = null
  try {
    bytes = await readFile(path)
  } catch {
    // on read failure, fall back to the legacy-format message
  }
  const parent = dialogParent()
  // a headless export has no one to ask, so an encrypted deck is simply not opened
  if (bytes !== null && cfbKind(bytes) === 'encrypted' && isHeadlessMode()) return 'rejected'
  if (bytes !== null && cfbKind(bytes) === 'encrypted') {
    const prompt = passwordPromptFactory?.(parent, basename(path))
    let unlocked: Awaited<ReturnType<typeof unlockOfficeFile>> | 'failed'
    try {
      unlocked = await unlockOfficeFile(
        bytes,
        prompt?.ask ??
          (() =>
            Promise.reject(new OfficeDecryptError('unsupported', 'no password prompt available'))),
      )
    } catch (error) {
      if (!(error instanceof OfficeDecryptError)) throw error
      unlocked = 'failed'
    } finally {
      prompt?.close()
    }
    if (unlocked === null) return 'rejected'
    if (unlocked !== 'failed') {
      return { bytes: new Uint8Array(unlocked.bytes), password: unlocked.password }
    }
  }
  const encrypted = bytes !== null && cfbKind(bytes) === 'encrypted'
  const options = {
    type: 'warning' as const,
    buttons: [tm('legacyPptOk')],
    message: tm(encrypted ? 'encryptedPptxTitle' : 'legacyPptTitle'),
    detail: tm(encrypted ? 'encryptedPptxBody' : 'legacyPptBody'),
  }
  if (parent) await dialog.showMessageBox(parent, options)
  else await dialog.showMessageBox(options)
  return 'rejected'
}

/** Package bytes as they land on disk: re-encrypted for a deck opened with a password. */
function deckFileBytes(bytes: Uint8Array, password: string | null): Buffer {
  const plain = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return password === null ? plain : encryptOoxml(plain, password)
}

const protectionWrites = new WeakSet<Session>()

/**
 * Write the session's deck to `filePath`. A plain deck streams to disk
 * (savePptxToFile) through a sibling temp; an encrypted one has to be
 * encrypted as one buffer, so it is assembled in memory, encrypted, then
 * written atomically — its plaintext never touches the disk.
 */
async function writeDeckFile(
  session: Session,
  filePath: string,
  applyPasswordChange = false,
): Promise<void> {
  await withDocumentWriteLock(filePath, async () => {
    if (protectionWrites.has(session)) throw new Error('A password save is already in progress')
    const state = openPasswordOf(session)
    const snapshot = state.snapshot(applyPasswordChange)
    const sourcePath = session.path
    const sourceHash = session.diskState?.hash
    if (snapshot.change !== null) {
      protectionWrites.add(session)
      try {
        const targetState = sourcePath === filePath ? null : await deckDiskState(filePath)
        const data = deckFileBytes(await savePptx(session.opened), snapshot.password)
        await atomicWriteVia(filePath, (tmp) => writeFile(tmp, data, { mode: 0o600 }), {
          requireRename: true,
          beforeReplace: async () => {
            if (
              sourcePath &&
              (!sourceHash || (await deckDiskState(sourcePath))?.hash !== sourceHash)
            ) {
              throw new Error(
                'The presentation changed on disk. Reopen it before changing its password.',
              )
            }
            if (sourcePath !== filePath) {
              const current = await deckDiskState(filePath)
              if ((current?.hash ?? null) !== (targetState?.hash ?? null)) {
                throw new Error('The save destination changed on disk')
              }
            }
            if (!sessionIsOpen(session) || session.path !== sourcePath)
              throw new Error('The presentation changed')
            const copies = [fileRecoveryId(filePath)]
            if (sourcePath && sourcePath !== filePath) copies.push(fileRecoveryId(sourcePath))
            if (session.recoveryId) copies.push(session.recoveryId)
            for (const identity of copies) {
              if (
                recoveryStore.deleteCopy(identity, 'saved') === 'refused' ||
                recoveryStore.copyInfo(identity)
              ) {
                throw new Error('Could not remove the previous recovery copy')
              }
            }
            copyMarks.delete(session)
            keepInMemory(filePath, keptParts())
          },
        })
        state.commit(snapshot)
      } finally {
        protectionWrites.delete(session)
      }
      return
    }
    if (
      session.path === filePath &&
      (await isModifiedSince(session.diskState, filePath)) &&
      (snapshot.password !== null || (await fileHasCfbHeader(filePath).catch(() => false)))
    )
      throw new Error('The presentation protection changed. Reopen the file before saving.')
    if (snapshot.password === null) {
      // savePptxToFile truncates the path it streams into, so the deck goes out
      // through a sibling temp renamed over `filePath` once the stream finished:
      // a save that dies mid-way leaves the previous deck on disk (genoffice#2123)
      let saved: SavedDeck
      let written: string
      await atomicWriteVia(
        filePath,
        async (tmp) => {
          written = tmp
          saved = await savePptxToFile(session.opened, tmp)
        },
        { beforeReplace: () => moveToSaved(saved, written, filePath, keptParts()) },
      )
      return
    }
    const bytes = deckFileBytes(await savePptx(session.opened), snapshot.password)
    keepInMemory(filePath, keptParts())
    await atomicWriteFile(filePath, bytes)
  })
}

/** Register the deck's usable embedded fonts before layout. */
function adoptEmbeddedFonts(opened: OpenedPptx): void {
  try {
    adoptDeckFonts(opened, listEmbeddedFonts(opened.archive))
  } catch {
    // Embedded fonts are best-effort: a malformed fntdata must never block opening
  }
  // Metafile pictures draw text through canvas fonts: resolving their facenames here puts the
  // Office-private faces (Yu Gothic UI, MS PGothic…) on the renderer's private-font list before
  // the EMF/WMF previews rasterize.
  try {
    const metrics = getFontMetrics(opened)
    for (const f of listMetafileFonts(opened.archive))
      metrics.displayFamily?.({
        fontFamily: f.family,
        fontSizePx: 100,
        bold: f.bold,
        italic: f.italic,
      })
  } catch {
    // best-effort as well
  }
}

/** A new view that opens on another view's deck instead of a blank one: target wc id → source wc id. */
const sessionShares = new Map<number, number>()

/**
 * Makes the view `targetWcId` open on the deck shown in `sourceWcId` when it asks for its first
 * deck: the shell's split of an untitled deck (decision 0228). A saved deck needs nothing, its
 * second view finds the session by path.
 */
export function shareSlidesSession(sourceWcId: number, targetWcId: number): void {
  if (sessions.has(sourceWcId)) sessionShares.set(targetWcId, sourceWcId)
}

async function openAndBuild(
  wc: WebContents,
  path: string,
  fitWidthPx: number,
  unlocked?: UnlockedDeck,
): Promise<OpenResult> {
  // Same file already open in another window: attach to that session instead of
  // opening an independent copy (which would silently lose the loser's edits on
  // save). Both windows then see the same live deck; edits propagate via
  // scheduleDeckBroadcast. Untitled sessions have path '' and never alias.
  const wanted = resolve(path)
  for (const [id, existing] of sessions) {
    if (id === wc.id || !existing.path || resolve(existing.path) !== wanted) continue
    // the deck is already open: its live content wins over any recovery decision
    openDecisionByWc.delete(wc.id)
    showDeck(wc.id, existing)
    scheduleHistoryNotify(existing)
    await pushRecent(path)
    slidesOpenedHook?.(wc, path, 'opened')
    return {
      path: existing.path,
      slides: buildAllRenderSlides(existing.opened, fitWidthPx),
      size: { cx: existing.opened.deck.size.cx, cy: existing.opened.deck.size.cy },
      defaultFont: deckDefaultFont(existing.opened),
      ...(existing.openPassword?.status.protected ? { encrypted: true } : {}),
    }
  }
  const { size: length } = await stat(path)
  const copy = await chosenRecoveryCopy(wc.id, path, unlocked?.password)
  const recovered = copy !== null
  await shapedMetricsReady() // Lay out only after complex-script shaped metrics are ready, avoiding an init race falling back to estimation
  let opened: OpenedPptx
  try {
    if (copy) opened = await openDeckCopy(copy, path)
    else if (unlocked) opened = await openPptx(unlocked.bytes)
    // a 0-byte .pptx is an empty deck, not a corrupt one: open the blank template
    // under the file's own path so Save writes back to it
    else if (length === 0) opened = await openPptx(await createBlankPptx({ lang: uiLangTag() }))
    else opened = await openPptxFile(path)
  } catch (error) {
    // an unreadable copy: the open fails as before, and the copy is no tab's
    if (recovered) copyNotOpened(fileRecoveryId(path), undefined)
    throw error
  }
  adoptEmbeddedFonts(opened)
  // the split-view save guard's baseline: the file's disk state as this copy read it
  const fromFile = !copy && !unlocked && length > 0
  const diskState = await deckDiskState(path, fromFile ? opened.deck.originalHash : undefined)
  showDeck(wc.id, {
    path,
    opened,
    fitWidthPx,
    undoStack: [],
    redoStack: [],
    ...(recovered ? { metaDirty: true } : {}),
    ...(diskState === null ? {} : { diskState }),
    ...(unlocked === undefined ? {} : { openPassword: new DocumentPassword(unlocked.password) }),
  })
  const session = sessions.get(wc.id)!
  scheduleHistoryNotify(session)
  // the restored copy holds this deck as it is now: no new copy until it changes
  if (recovered) copyMarks.set(session, contentMark(session))
  await pushRecent(path)
  slidesOpenedHook?.(wc, path, 'opened')
  let slides = buildAllRenderSlides(opened, fitWidthPx)
  // If the first layout pass had complex-script misses (Arabic/Thai etc.), re-lay out once with renderer-measured widths
  // (or it would not load a face the text was measured with)
  const refused = (srcs: string[]): void => {
    if (rejectPrivateFaces(srcs, deckFontsOf(opened))) dropFontMetrics()
  }
  if (await refineComplexWidths(wc, refused)) slides = buildAllRenderSlides(opened, fitWidthPx)
  if (recovered) {
    // An open shows the deck as clean; the deck-changed message right after it
    // makes the renderer ask the session, which answers "unsaved".
    const size = { cx: opened.deck.size.cx, cy: opened.deck.size.cy }
    setImmediate(() => {
      if (!wc.isDestroyed()) wc.send('slides:deck-changed', { slides, size })
    })
  }
  return {
    path,
    slides,
    size: { cx: opened.deck.size.cx, cy: opened.deck.size.cy },
    defaultFont: deckDefaultFont(opened),
    ...(unlocked !== undefined ? { encrypted: true } : {}),
  }
}

/** Where a new deck's first-save dialog starts: the configurable default save folder (falls back to <Documents>/<product name>) */
function getDraftsDir(): string {
  return configuredDefaultSaveDir(app)
}

/** Sanitize an AI-provided topic/title into a safe filename base: strip illegal path chars, collapse whitespace, cap length; null if invalid. */
function sanitizeDraftBaseName(raw: string | undefined): string | null {
  if (!raw) return null
  const cleaned = raw
    // eslint-disable-next-line no-control-regex -- stripping control chars is the point here
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    // Strip leading/trailing dots (Windows disallows a trailing dot; a hidden-file prefix is meaningless here)
    .replace(/^\.+|\.+$/g, '')
    .trim()
  if (!cleaned) return null
  return cleaned.length > 40 ? cleaned.slice(0, 40).trim() : cleaned
}

/**
 * An AI-generated deck is not written anywhere on its own (decision 0061: no
 * file appears in the user's folders unless they save). An untitled deck stays
 * unsaved, covered by its recovery copy; its generated name is what the first
 * save offers, and that save asks where. A deck with a file stays on its file.
 */
function nameGeneratedDeck(session: Session, deckName?: string): void {
  markMetaDirty(session)
  if (session.path) return
  const base = sanitizeDraftBaseName(deckName)
  if (base && !session.firstSaveName) session.firstSaveName = `${base}.pptx`
  session.askPathOnFirstSave = true
}

/**
 * The file name an untitled deck is written under in a project folder (spec
 * 6): its suggested first-save name, else the untitled name; a bare name with
 * the .pptx extension (the folder is the shell's to choose).
 */
function projectDeckFileName(firstSaveName: string | undefined): string {
  const named = firstSaveName ? basename(firstSaveName).replace(/\.pptx$/i, '') : ''
  const base = sanitizeDraftBaseName(named) ?? sanitizeDraftBaseName(tm('untitledDeck'))
  return `${base ?? 'presentation'}.pptx`
}

/** Theme body (minor) Latin font: fallback shown in the ribbon font box when the selection has no text element. */
function deckDefaultFont(opened: OpenedPptx): string | undefined {
  try {
    const slidePath = opened.archive.readPresentation().slidePaths[0]
    if (!slidePath) return undefined
    const themePath = opened.archive.resolveSlideChain(slidePath).themePath
    const xml = themePath ? opened.archive.readText(themePath) : undefined
    return xml ? parseTheme(xml).minorFont : undefined
  } catch {
    return undefined
  }
}

// The single funnel for non-dry transactions in this module: every applied
// batch lands in the session's op journal (collab groundwork).
function journaledTxn(
  session: Session,
  source: Exclude<OpLogEntry['source'], 'reset'>,
  req: TxnRequest,
): TxnResult {
  const r = runTxn(session.opened, req)
  if (r.applied) {
    journalOps(session, source, r.records ?? [])
    scheduleDeckBroadcast(session)
  }
  return r
}

/** The objects a text pick of the ribbon reaches: those named, and members of the groups named. */
type TextTargets = Pick<
  SetElementFontOp,
  'slideIndex' | 'sourceIds' | 'members' | 'cells' | 'groupId' | 'smartArtNode'
>

const textTargetOps = (at: TextTargets) => [
  ...at.sourceIds.map((id) => ({
    target: { slide: at.slideIndex, el: id },
    ...(at.groupId ? { group: at.groupId } : {}),
    ...(at.cells ? { cells: at.cells } : {}),
    ...(at.smartArtNode ? { node: at.smartArtNode } : {}),
  })),
  ...(at.members ?? []).map((m) => ({
    target: { slide: at.slideIndex, el: m.sourceId },
    group: m.groupId,
  })),
]

/** The slide as it is drawn once the boxes of those objects follow their text (refitBoxes). */
function refitTargets(session: Session, at: TextTargets): RenderSlide | null {
  const drawn = refitBoxes(
    session,
    at.slideIndex,
    at.sourceIds,
    rebuildSlide(session, at.slideIndex),
    { groupId: at.groupId },
  )
  const groups = [...new Set((at.members ?? []).map((m) => m.groupId))]
  return groups.length ? refitBoxes(session, at.slideIndex, groups, drawn) : drawn
}

/** Ops that change the text of a box or the room it has. */
/** Presses of one arrow key that follow within this time are one undo step */
const NUDGE_RUN_MS = 1000
const REFIT_OPS = new Set([
  'setText',
  'setFont',
  'setParagraphFormat',
  'setTextBodyProps',
  'setTransform',
  'addElement',
  'addSmartArt',
])
/**
 * AI batch surface core, shared by the `slides:apply-txn` IPC handler and the
 * shell's MCP slides bridge (one implementation so both stay behaviorally
 * identical): raw ops arrive as one transaction. The registry validates (guided
 * errors), the executor owns atomicity/rollback/journal; dry-run rehearses the
 * plan without touching the deck or its history.
 */
export function applySessionTxn(session: Session, req: ApplyTxnOp): ApplyTxnResult | null {
  const ops = Array.isArray(req?.ops) ? (req.ops as Parameters<typeof runTxn>[1]['ops']) : []
  if (ops.length === 0 || ops.length > 50) {
    return {
      applied: false,
      failures: [
        { index: 0, error: 'ops must be a non-empty array (at most 50 per transaction).' },
      ],
    }
  }
  const isolation = req.isolation === 'per_op' ? ('per_op' as const) : ('atomic' as const)
  const compact = (fails?: Array<{ index: number; error: string }>) =>
    fails?.map((f) => ({ index: f.index, error: f.error }))
  if (req.dryRun) {
    const r = runTxn(session.opened, { ops, isolation, dryRun: true })
    return {
      applied: false,
      dryRun: true,
      plan: r.plan ?? [],
      ...(r.failures?.length ? { failures: compact(r.failures) } : {}),
    }
  }
  // Plan before pushing history (a no-op request must not clear the redo stack)
  const plan = runTxn(session.opened, { ops, isolation, dryRun: true })
  const invalid = plan.failures?.length ?? 0
  if (isolation === 'atomic' ? invalid > 0 : invalid >= ops.length) {
    return { applied: false, failures: compact(plan.failures) }
  }
  pushHistory(session)
  const r = journaledTxn(session, 'batch', { ops, isolation })
  if (!r.applied) {
    session.undoStack.pop()
    return { applied: false, failures: compact(r.failures) }
  }
  // Some ops change only package state (setNotes, a theme commit) and leave no
  // element dirty, so without this the session would still look clean and a
  // close could discard the edit. Element-level ops set their own flags; this
  // covers the archive-only ones.
  markMetaDirty(session)
  // Post-pass mirroring the dedicated shims (refitting and reparsing are render concerns and
  // live outside the executor): boxes whose text or room changed are refitted, level changes
  // materialize, and XML-patching ops reparse the page so the final render reflects them.
  // Slides are re-found by the executor-stamped durable id: a numeric target.slide drifts
  // when a later structural op (deleteSlide/moveSlide/duplicateSlide) shifts pages.
  const slideIdxOf = (rec: OpRecord): number => {
    if (rec.slideId)
      return session.opened.deck.slides.findIndex((s) => slideDurableId(s) === rec.slideId)
    return -1
  }
  const renderedByIdx = new Map<number, ReturnType<typeof rebuildSlide>>()
  for (const rec of r.records ?? []) {
    const o = rec.op
    const idx = slideIdxOf(rec)
    if (idx < 0) continue
    if (o.op === 'setTableStyle' || o.op === 'setChart') {
      rebuildSlideWithReparse(session, idx)
      renderedByIdx.delete(idx)
      continue
    }
    if (!REFIT_OPS.has(o.op)) continue
    if (
      o.op === 'setParagraphFormat' &&
      (o.format as { indentDelta?: number } | undefined)?.indentDelta
    ) {
      materializeSlide(session.opened, idx)
      renderedByIdx.delete(idx)
      continue
    }
    const rendered = renderedByIdx.has(idx) ? renderedByIdx.get(idx)! : rebuildSlide(session, idx)
    const refs = [o.target?.el, ...(rec.created ?? [])].filter((ref) => ref != null)
    renderedByIdx.set(
      idx,
      refitBoxes(session, idx, refs, rendered, {
        ...(o.group ? { groupId: String(o.group) } : {}),
        // a box an op gives a size keeps it, and its text is made to fit
        ...(o.op === 'setTransform' || o.op.startsWith('add') ? { only: 'shrink' } : {}),
      }),
    )
  }
  return {
    applied: true,
    records: (r.records ?? []).map((rec) => ({
      op: rec.op.op,
      ...(rec.op.target
        ? { target: `${rec.op.target.slide}${rec.op.target.el ? `/${rec.op.target.el}` : ''}` }
        : {}),
      ...(rec.created ? { created: rec.created } : {}),
    })),
    ...(r.failures?.length ? { failures: compact(r.failures) } : {}),
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
  }
}

/** Legacy fixed color schemes (AI tools/old files still pass these keys; kept as fallback). */
const CHART_COLOR_SCHEMES: Record<string, string[]> = {
  default: [],
  blue: ['#2E75B6', '#4472C4', '#5B9BD5', '#70AD47', '#ED7D31'],
  warm: ['#ED7D31', '#FFC000', '#FF0000', '#C55A11', '#833C00'],
  cool: ['#0070C0', '#00B0F0', '#00B0A0', '#7030A0', '#2E75B6'],
  mono: ['#404040', '#666666', '#888888', '#AAAAAA', '#CCCCCC'],
}

/** PowerPoint default theme accent sequence (fallback when the deck has no theme colors). */
const FALLBACK_ACCENTS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47']

/** Mix a hex color with black/white by ratio (for mono-gradient steps). */
function mixHex(hex: string, target: number, ratio: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return hex
  const v = parseInt(m[1]!, 16)
  const ch = (x: number) => Math.round(x + (target - x) * ratio)
  const r = ch((v >> 16) & 255)
  const g = ch((v >> 8) & 255)
  const b = ch(v & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').toUpperCase()}`
}

/** Current deck's theme accent1..6 (read from the theme part of the first slide's inheritance chain). */
function deckAccents(opened: OpenedPptx): string[] {
  const slide = opened.deck.slides[0]
  if (!slide) return FALLBACK_ACCENTS
  try {
    const chain = opened.archive.resolveSlideChain(slide.path)
    const xml = chain.themePath ? opened.archive.readText(chain.themePath) : null
    const colors = xml ? parseTheme(xml).colors : undefined
    const acc = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']
      .map((k) => colors?.[k])
      .filter((c): c is string => !!c)
    return acc.length >= 3 ? acc : FALLBACK_ACCENTS
  } catch {
    return FALLBACK_ACCENTS
  }
}

/** Theme-derived color schemes for the chart "Change Colors" gallery: two colorful sets + one mono gradient per accent. */
function chartColorSchemes(
  opened: OpenedPptx,
): Array<{ key: string; label: string; colors: string[] }> {
  const acc = deckAccents(opened)
  const rot = [...acc.slice(3), ...acc.slice(0, 3)]
  const mono = (c: string) => [
    mixHex(c, 0, 0.25),
    c,
    mixHex(c, 255, 0.25),
    mixHex(c, 255, 0.45),
    mixHex(c, 255, 0.65),
  ]
  return [
    { key: 'default', label: tm('schemeThemeDefault'), colors: [] },
    { key: 'colorful', label: tm('schemeColorful'), colors: acc },
    { key: 'colorful2', label: tm('schemeColorful2'), colors: rot },
    ...acc.map((c, i) => ({
      key: `mono-accent${i + 1}`,
      label: tm('schemeMono', { n: i + 1 }),
      colors: mono(c),
    })),
  ]
}

/** After a successful Slides → PDF export: open the file in a PDF tab (shell)
 * or reveal it in the folder (standalone). Tab-opening failure must not
 * report the export itself as failed — the file is already persisted. */
function openExportedPdf(path: string): void {
  // Headless export must stay silent: no tab, no Finder window.
  if (isHeadlessMode()) return
  try {
    if (runtime.openGeneratedPath?.(path)) return
  } catch (err) {
    console.warn('[slides] Failed to open exported PDF:', err)
  }
  shell.showItemInFolder(path)
}

let ipcRegistered = false

export function registerSlidesIpc(): void {
  if (ipcRegistered) return
  ipcRegistered = true

  // AI-generated slide pages land in app-owned temp directories; sweep
  // expired ones at startup (never at land time — markers can be redeemed
  // more than once), mirroring the sheets pasted-file cleanup.
  void cleanupExpiredGeneratedPages(app.getPath('temp'))

  // shared with the other editor modules — last (identical) registration wins
  ipcMain.removeHandler('app:get-language')
  ipcMain.handle('app:get-language', () => getUiLang())

  // shared with the other editor modules — last (identical) registration wins
  ipcMain.removeHandler('app:font-family-info')
  ipcMain.handle('app:font-family-info', (_event, families: unknown) => familyInfoFor(families))

  // Screen recording: source dispatch for the renderer's navigator.mediaDevices.getDisplayMedia.
  // macOS prefers the system picker (with its permission flow), falling back to the first screen.
  void app.whenReady().then(() => {
    electronSession.defaultSession.protocol.handle('genoffice-slide-media', async (request) => {
      const played = playedMedia(request.url)
      if (played) return streamPart(played.part, played.mime, request.headers.get('Range'))
      const media = await readSlideMedia(request.url)
      if (!media) return new Response(null, { status: 404 })
      return new Response(media.body as BodyInit, {
        headers: {
          'Content-Type': media.mime,
          'Content-Length': String(media.body.byteLength),
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      })
    })
    try {
      electronSession.defaultSession.setDisplayMediaRequestHandler(
        (request, callback) => {
          if (!isSlidesScreenRecordingSource(request.frame?.url, runtime.rendererDevUrl)) {
            callback({})
            return
          }
          desktopCapturer
            .getSources({ types: ['screen', 'window'] })
            .then((sources) => {
              if (sources[0]) callback({ video: sources[0] })
              else callback({})
            })
            .catch(() => callback({}))
        },
        { useSystemPicker: true },
      )
    } catch {
      /* Older Electron lacks this API: the screen-record button will get no stream and report failure */
    }
  })

  const fontsAt = (e: Electron.IpcMainInvokeEvent) => deckFontsOf(sessions.get(e.sender.id)?.opened)
  ipcMain.handle('slides:private-font-faces', (e) => listPrivateFontFaces(fontsAt(e)))
  ipcMain.handle('slides:private-font-data', (e, id: string) => getPrivateFontData(id, fontsAt(e)))
  ipcMain.handle('slides:private-font-rejected', (e, srcs: string[]) => {
    if (!rejectPrivateFaces(srcs, fontsAt(e))) return
    dropFontMetrics()
    layOutAgain()
  })

  initFontStore()
  initTemplateFonts()
  registerTemplateFontsIpc()
  registerTemplateCoverIpc()
  // Fonts changed: rebuild every open session and push the relaid-out slides + a re-sync ping
  // to all attached windows.
  const layOutAgain = (): void => {
    const seen = new Set<Session>()
    for (const [wcId, session] of sessions) {
      if (seen.has(session)) continue
      seen.add(session)
      const payload = {
        slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
        size: { cx: session.opened.deck.size.cx, cy: session.opened.deck.size.cy },
      }
      for (const id of attachedIds(session))
        webContents.fromId(id)?.send('slides:deck-changed', payload)
      void wcId
    }
    for (const wc of webContents.getAllWebContents()) wc.send('slides:fonts-changed')
  }
  // Local install: a fresh registry finds the new files
  const afterFontsChanged = (): void => {
    resetFontMetrics()
    layOutAgain()
  }
  ipcMain.handle('slides:font-install-local', async () => {
    const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'ttc', 'otc'] }],
    })
    if (r.canceled || !r.filePaths.length) return { families: [] }
    const families = installLocalFontFiles(r.filePaths)
    if (families.length) afterFontsChanged()
    return { families }
  })

  // Shared shim core: one undo step wrapping a transaction; on failure the step is
  // erased (the executor already restored the model, so history stays consistent).
  // Handlers keep only surface translation and result shaping around this.
  // Plan first: pushHistory clears the redo stack (and can evict the oldest undo
  // entry at the cap), so an invalid request must not touch history at all —
  // legacy handlers validated existence before their history push.

  const sessionTxn = (
    session: Session,
    req: TxnRequest,
    source: Exclude<OpLogEntry['source'], 'reset'> = 'edit',
  ): TxnResult | null => {
    const plan = runTxn(session.opened, { ...req, dryRun: true })
    const invalid = plan.failures?.length ?? 0
    if ((req.isolation ?? 'atomic') === 'atomic' ? invalid > 0 : invalid >= req.ops.length)
      return null
    pushHistory(session)
    const r = journaledTxn(session, source, req)
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    return r
  }
  /** An arrow key's transaction: in the step of the press before it when that was the same, just now */
  const nudgeTxn = (session: Session, what: string, req: TxnRequest): TxnResult | null => {
    const last = session.nudge
    const goesOn =
      what === last?.what &&
      Date.now() - last.at < NUDGE_RUN_MS &&
      session.undoStack.at(-1) === last.step
    const r = goesOn ? journaledTxn(session, 'edit', req) : sessionTxn(session, req)
    if (!r?.applied) return null
    const step = session.undoStack.at(-1)
    session.nudge = step && { what, at: Date.now(), step }
    return r
  }
  registerTableIpc(sessionTxn)
  registerViewIpc()
  registerMasterIpc({
    txn: sessionTxn,
    more: (session, req) => journaledTxn(session, 'edit', req),
    nudge: nudgeTxn,
    insert: (session, slide, op, part) => insertObjectOp(session, slide, op, { part }),
    stroke: (stroke) => strokePatch(stroke),
    fill: fillPatch,
  })
  registerObjectsIpc(sessionTxn)
  registerAccessibilityIpc(sessionTxn)
  registerCompareIpc({
    txn: sessionTxn,
    pick: async () => {
      const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
        properties: ['openFile'],
        filters: [{ name: 'PowerPoint', extensions: ['pptx'] }],
      })
      return r.canceled ? null : (r.filePaths[0] ?? null)
    },
    open: async (path) => {
      const prepared = await preparePptxOpen(path)
      if (prepared === 'rejected') return null
      return prepared === 'plain' ? openPptxFile(path) : openPptx(prepared.bytes)
    },
    letGo: (parts) => closeFilesOf(parts, keptParts()),
    touched: markMetaDirty,
  })
  registerSmartArtIpc(sessionTxn)
  const sameStep = (session: Session, req: TxnRequest) => journaledTxn(session, 'edit', req)
  const pickFile = async (options: Electron.OpenDialogOptions): Promise<string | null> => {
    const r = await showOpenDialogWithMemory(dialog, dialogParent(), options)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  }
  registerPasteIpc(sessionTxn, sameStep)
  registerModel3dIpc(sessionTxn, sameStep, pickFile)
  registerScreenshotIpc()
  registerShowIpc(sessionTxn)
  const pickSavePath = async (options: Electron.SaveDialogOptions): Promise<string | null> => {
    const r = await showSaveDialogWithMemory(dialog, dialogParent(), options, getDraftsDir())
    return r.canceled ? null : (r.filePath ?? null)
  }
  registerMediaIpc(sessionTxn, pickSavePath)
  registerVideoExportIpc(pickSavePath)
  registerActionsIpc(sessionTxn, pickFile)
  registerThemeColorsIpc({
    txn: sessionTxn,
    redraw: (session, fitWidthPx) => {
      // Resolved colors are kept with the elements: the deck is read again, in memory
      session.opened = reparseDeck(session.opened)
      markMetaDirty(session)
      session.fitWidthPx = fitWidthPx
      return buildAllRenderSlides(session.opened, fitWidthPx)
    },
  })

  ipcMain.handle('slides:open', async (e, fitWidthPx: number) => {
    const parent = dialogParent()
    const options = {
      properties: ['openFile' as const],
      filters: [{ name: 'PowerPoint', extensions: ['pptx', 'ppt'] }],
    }
    const r = await showOpenDialogWithMemory(dialog, parent, options)
    if (r.canceled || !r.filePaths[0]) return null
    if (handOffLegacyPpt(r.filePaths[0])) return null
    const prepared = await preparePptxOpen(r.filePaths[0])
    if (prepared === 'rejected') return null
    return openAndBuild(
      e.sender,
      r.filePaths[0],
      fitWidthPx,
      prepared === 'plain' ? undefined : prepared,
    )
  })

  ipcMain.handle('slides:open-path', async (e, path: string, fitWidthPx: number) => {
    if (!path || !existsSync(path)) return null
    // renderer-facing open channel: a deck this view's user put in front of
    // the app (dropped — the preload bridge records it) or opened before.
    if (process.env.GENOFFICE_E2E !== '1' && !sharedPathGrants().has(e.sender.id, path)) return null
    if (handOffLegacyPpt(path)) return null
    const prepared = await preparePptxOpen(path)
    if (prepared === 'rejected') return null
    return openAndBuild(e.sender, path, fitWidthPx, prepared === 'plain' ? undefined : prepared)
  })

  ipcMain.handle('slides:consume-pending-open', async (e, fitWidthPx: number) => {
    // renderer app just mounted: safe to reveal the vibrancy material behind
    // the (now painted) page without flashing raw desktop during load
    vibFlip.get(e.sender.id)?.('#00000000')
    // a recovery copy the shell asked this view to open may still be loading
    await pendingUntitledCopyByWc.get(e.sender.id)
    const queued = pendingByWc.get(e.sender.id) ?? pendingOpenPath
    if (queued) {
      // Clear the queue only after a successful open: a file that did not open stays queued for
      // this view (retry button, mid-flight renderer reload), and no other view picks it up
      pendingByWc.set(e.sender.id, queued)
      if (pendingOpenPath === queued) pendingOpenPath = null
      if (!existsSync(queued)) return openFailure(queued, 'missing')
      try {
        // A legacy .ppt (possibly misnamed .pptx) can never parse, and an encrypted
        // deck whose prompt was cancelled will not open: the user was told, or chose it
        const prepared = await preparePptxOpen(queued)
        if (prepared === 'rejected') return openFailure(queued, 'declined')
        const result = await openAndBuild(
          e.sender,
          queued,
          fitWidthPx,
          prepared === 'plain' ? undefined : prepared,
        )
        if (pendingByWc.get(e.sender.id) === queued) pendingByWc.delete(e.sender.id)
        return result
      } catch (error) {
        console.warn('[slides] deck did not open:', error)
        return openFailure(queued, openFailureReason(error))
      }
    }
    // A new tab that starts with a given deck (a conversion's result, T17): taken once, unsaved
    const seeded = await openSlidesSeed(e.sender, fitWidthPx, deckDefaultFont, openDeckCopy)
    if (seeded) {
      // a restored recovery copy: its content now lives in this tab
      const restored = sessions.get(e.sender.id)
      if (restored?.recoveryId) {
        recoveryStore.markCopyLoaded(restored.recoveryId)
        copyMarks.set(restored, contentMark(restored))
      }
      return seeded
    }
    // No queued path but the main process already has a session (remount after an HMR full
    // reload/crash recovery) -> restore from the session; otherwise the document is lost leaving
    // only the start screen, and reopening the same file just activates this empty tab with no
    // way to self-heal
    const session = sessions.get(e.sender.id)
    if (session) {
      session.fitWidthPx = fitWidthPx
      return {
        path: session.path,
        slides: buildAllRenderSlides(session.opened, fitWidthPx),
        size: { cx: session.opened.deck.size.cx, cy: session.opened.deck.size.cy },
        defaultFont: deckDefaultFont(session.opened),
        ...(session.openPassword?.status.protected ? { encrypted: true } : {}),
      } satisfies OpenResult
    }
    return null
  })

  // Shim over the canonical setText op (rich-text rebuild, link rels, resource cleanup,
  // level rematerialization live in the op); autofit is a render concern and stays here.
  ipcMain.handle('slides:edit-text', (e, op: EditTextOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    // A change of level reparses the slide inside the op
    const refs = lastingRefs(session.opened.deck.slides[op.slideIndex], [op.sourceId])
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      ops: [
        {
          op: 'setText',
          target: { slide: op.slideIndex, el: op.sourceId },
          paragraphs: op.paragraphs,
          ...(op.groupId ? { group: op.groupId } : {}),
        },
      ],
    })
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    return refitBoxes(session, op.slideIndex, refs, rebuildSlide(session, op.slideIndex), {
      groupId: op.groupId,
    })
  })

  // Shim over the canonical setFont op: one per_op transaction covers the whole
  // selection (non-text elements fail their own op and are skipped, matching the
  // legacy "changed if any succeeded" semantics).
  ipcMain.handle('slides:set-element-font', (e, op: SetElementFontOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const font = {
      fontFamily: op.fontFamily,
      fontSizePt: op.fontSizePt,
      fontSizeStep: op.fontSizeStep,
      strike: op.strike,
      bold: op.bold,
      italic: op.italic,
      underline: op.underline,
      color: op.color,
      colorScheme: op.colorScheme,
      highlight: op.highlight,
      cap: op.cap,
      letterSpacingPt: op.letterSpacingPt,
      kernPt: op.kernPt,
      underlineStyle: op.underlineStyle,
      underlineColor: op.underlineColor,
      strikeStyle: op.strikeStyle,
      baselinePct: op.baselinePct,
      latinFontFamily: op.latinFontFamily,
      eaFontFamily: op.eaFontFamily,
      csFontFamily: op.csFontFamily,
    }
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      isolation: 'per_op',
      ops: textTargetOps(op).map((at) => ({ op: 'setFont', ...at, font })),
    })
    if (!r.applied) {
      session.undoStack.pop() // All non-text elements (images etc.): nothing happened, pop the just-pushed history
      return null
    }
    return refitTargets(session, op)
  })

  ipcMain.handle('slides:set-text-language', (e, op: SetTextLanguageOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { slides } = session.opened.deck
    const edits = textLanguageEdits(slides, op)
    if (!edits.length) return null
    const touched = new Set(edits.map((edit) => edit.target!.slide as number))
    pushHistory(session)
    // per_op keeps a copy of the slide for every edit: only when one object will not take it
    const all = journaledTxn(session, 'edit', { ops: edits })
    if (
      !all.applied &&
      !journaledTxn(session, 'edit', { isolation: 'per_op', ops: edits }).applied
    ) {
      session.undoStack.pop()
      return null
    }
    return buildSlideUpdate(
      session,
      slides.map((s) => s.path),
      [...touched],
    )
  })

  // Shim over the canonical setParagraphFormat op (same per_op selection semantics as setFont).
  ipcMain.handle('slides:set-element-paragraph-format', (e, op: SetElementParagraphFormatOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const format = {
      bullet: op.bullet,
      bulletChar: op.bulletChar,
      bulletFont: op.bulletFont,
      numType: op.numType,
      startAt: op.startAt,
      bulletImage: op.bulletImage,
      bulletHangEmu: op.bulletHangEmu,
      bulletSizePct: op.bulletSizePct,
      bulletColor: op.bulletColor,
      lineSpacingPct: op.lineSpacingPct,
      lineSpacingPt: op.lineSpacingPt,
      marLEmu: op.marLEmu,
      indentEmu: op.indentEmu,
      spaceBeforePt: op.spaceBeforePt,
      spaceAfterPt: op.spaceAfterPt,
      align: op.align,
      rtl: op.rtl,
      eaLnBrk: op.eaLnBrk,
      latinLnBrk: op.latinLnBrk,
      hangingPunct: op.hangingPunct,
      indentDelta: op.indentDelta,
    }
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      isolation: 'per_op',
      ops: textTargetOps(op).map((at) => ({ op: 'setParagraphFormat', ...at, format })),
    })
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    if (op.indentDelta) {
      // Level changes affect inherited defaults; bake into bytes then reparse
      const refs = lastingRefs(session.opened.deck.slides[op.slideIndex], op.sourceIds)
      materializeSlide(session.opened, op.slideIndex)
      return refitBoxes(session, op.slideIndex, refs, rebuildSlide(session, op.slideIndex))
    }
    return refitTargets(session, op)
  })

  // px→EMU (inverting the viewport scale) for one setTransform. In-group editing: the
  // pixel box is in group-local coords (with ext/chExt scaling baked in); divide out
  // the group scale first, then convert back to the child EMU coordinate system.
  const transformPayload = (
    session: Session,
    slideIndex: number,
    fitWidthPx: number,
    item: Omit<EditTransformOp, 'slideIndex' | 'fitWidthPx' | 'preview'>,
  ) => {
    const slide = session.opened.deck.slides[slideIndex]
    if (!slide) return null
    const childId = item.groupId
      ? resolveGroupChildId(slide, item.groupId, item.sourceId)
      : item.sourceId
    const grpChild = item.groupId ? findGroupChild(slide, item.groupId, childId) : null
    if (item.groupId && !grpChild) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    let box: { x: number; y: number; cx: number; cy: number }
    if (grpChild) {
      const ch = grpChild.grp.childOffset
      const chX = ch?.x ?? grpChild.grp.transform.offset.x
      const chY = ch?.y ?? grpChild.grp.transform.offset.y
      const gExt = grpChild.grp.transform.offset
      const gsx = ch?.cx ? gExt.cx / ch.cx : 1
      const gsy = ch?.cy ? gExt.cy / ch.cy : 1
      box = {
        x: toEmu(item.xPx / gsx) + chX,
        y: toEmu(item.yPx / gsy) + chY,
        cx: toEmu(item.wPx / gsx),
        cy: toEmu(item.hPx / gsy),
      }
    } else {
      box = { x: toEmu(item.xPx), y: toEmu(item.yPx), cx: toEmu(item.wPx), cy: toEmu(item.hPx) }
    }
    return {
      op: 'setTransform' as const,
      target: { slide: slideIndex, el: item.sourceId },
      box,
      rotDeg: item.rotationDeg,
      // Tables redistribute gridCol widths / tr heights so the file matches the frame
      ...(item.groupId ? { group: item.groupId } : { resizeTableGrid: true }),
    }
  }

  // Shim over the canonical setTransform op. Preview-gesture undo bookkeeping is a
  // surface concern and stays here.
  ipcMain.handle('slides:edit-transform', (e, op: EditTransformOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const payload = transformPayload(session, op.slideIndex, op.fitWidthPx, op)
    if (!payload) return null
    // Validate BEFORE the preview bookkeeping: a failed first preview must not set
    // transformPreview (later frames would skip pushHistory and the eventual commit
    // would lose its undo step) and must not clear the redo stack.
    if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
    const sizeOf = (): string => {
      const s = session.opened.deck.slides[op.slideIndex]
      const el = op.groupId
        ? s && findGroupChild(s, op.groupId, resolveGroupChildId(s, op.groupId, op.sourceId))?.child
        : s?.elements.find((x) => matchesElementRef(x, op.sourceId))
      return el ? `${el.transform.offset.cx}x${el.transform.offset.cy}` : ''
    }
    // The preview frames of a gesture have already put the new size into the model
    const before = session.transformPreview ? '' : sizeOf()
    if (before) session.previewFrom = parseInt(before, 10)
    // The text of a table grows once, at the end: whole points would add up to nothing on the way
    const grown = op.scaleText && !op.preview && payload.box.cx / (session.previewFrom || Infinity)
    const ops = [grown ? { ...payload, scaleText: Math.min(100, Math.max(0.01, grown)) } : payload]
    // Undo semantics for preview gestures: one whole drag = one undo step.
    // The first preview pushes a pre-gesture snapshot; later previews and the final commit do not.
    let pushed = false
    if (op.preview) {
      if (!session.transformPreview) {
        session.previewRedo = session.redoStack
        pushHistory(session)
        pushed = true
        session.transformPreview = true
      }
    } else if (session.transformPreview) {
      session.transformPreview = false
      session.previewRedo = undefined
    } else {
      pushHistory(session)
      pushed = true
    }
    // Journal only the settled commit: preview frames would flood the ring with
    // intermediate boxes (undo coalesces the gesture the same way via transformPreview).
    const r = op.preview ? runTxn(session.opened, { ops }) : journaledTxn(session, 'edit', { ops })
    if (!r.applied) {
      // Apply-time failure (e.g. a group-child slice that validation cannot see):
      // unwind everything this call did, including the preview flag it set — a stuck
      // flag would make later frames skip pushHistory and cost the commit its undo step.
      if (pushed) {
        session.undoStack.pop()
        if (op.preview) {
          session.transformPreview = false
          if (session.previewRedo) session.redoStack = session.previewRedo
          session.previewRedo = undefined
        }
      }
      return null
    }
    const rendered = rebuildSlide(session, op.slideIndex)
    if (op.preview || sizeOf() === before) return rendered
    return refitBoxes(session, op.slideIndex, [op.sourceId], rendered, { groupId: op.groupId })
  })

  // Escape mid-resize: the preview frames live in the model and their undo snapshot is the
  // pre-gesture state, so restoring that snapshot and dropping it leaves no trace of the gesture
  ipcMain.handle('slides:cancel-transform-preview', (e, op: { slideIndex: number }) => {
    const session = sessions.get(e.sender.id)
    if (!session || !session.transformPreview) return null
    session.transformPreview = false
    const snap = session.undoStack.pop()
    if (snap) restoreSnapshot(session, snap)
    if (session.previewRedo) session.redoStack = session.previewRedo
    session.previewRedo = undefined
    scheduleHistoryNotify(session)
    scheduleDeckBroadcast(session)
    return rebuildSlide(session, op.slideIndex)
  })

  // An arrow-key nudge or a multi-selection rotate: every item commits exactly like edit-transform,
  // the whole batch is one undo step (PowerPoint undoes the action, not each shape).
  ipcMain.handle('slides:edit-transform-multi', (e, op: EditTransformMultiOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const ops: NonNullable<ReturnType<typeof transformPayload>>[] = []
    for (const item of op.items) {
      const payload = transformPayload(session, op.slideIndex, op.fitWidthPx, item)
      if (!payload) return null
      ops.push(payload)
    }
    if (!ops.length) return null
    const ids = op.items.map((item) => item.sourceId)
    const r = op.nudge
      ? nudgeTxn(session, [op.nudge, op.slideIndex, ...ids].join(' '), { ops })
      : sessionTxn(session, { ops })
    if (!r) return null
    const rendered = rebuildSlide(session, op.slideIndex)
    if (!op.resized) return rendered
    const { groupId } = op.items[0]!
    return refitBoxes(session, op.slideIndex, ids, rendered, groupId ? { groupId } : {})
  })

  // Connector endpoint drag: box+flip re-derived from the two endpoints;
  // attach/detach writes a:stCxn/a:endCxn so the connector follows later shape moves
  ipcMain.handle('slides:edit-connector-endpoints', (e, op: EditConnectorEndpointsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setConnectorEndpoints',
          target: { slide: op.slideIndex, el: op.sourceId },
          p1: { x: toEmu(op.x1Px), y: toEmu(op.y1Px) },
          p2: { x: toEmu(op.x2Px), y: toEmu(op.y2Px) },
          start: op.start,
          end: op.end,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // Read-only: RenderSlide for every page of the current session (E2E driver/debug use, no state change)
  ipcMain.handle('slides:get-render-slides', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    return session.opened.deck.slides.map((_, i) => rebuildSlide(session, i))
  })

  // Shim: the whole selection is one atomic transaction of setTransform ops — the
  // executor's plan step reproduces the legacy "every element must exist" gate.
  ipcMain.handle('slides:batch-edit-transform', (e, op: BatchEditTransformOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: op.items.map((item) => ({
        op: 'setTransform',
        target: { slide: op.slideIndex, el: item.sourceId },
        box: { x: toEmu(item.xPx), y: toEmu(item.yPx), cx: toEmu(item.wPx), cy: toEmu(item.hPx) },
        rotDeg: item.rotationDeg,
        // Legacy parity: the batch path never redistributed table grids
      })),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // AI batch surface: raw ops arrive as one transaction — the shared core in
  // applySessionTxn (validation, atomicity/rollback/journal, autofit render pass)
  // is the same code the shell's MCP slides bridge drives.
  ipcMain.handle('slides:apply-txn', (e, req: ApplyTxnOp): ApplyTxnResult | null => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    return applySessionTxn(session, req)
  })

  // The whole edit script as ONE transaction: the collected primitives arrive in a
  // single IPC, compile to ops (script-map), and apply atomically — the executor
  // owns validation, rollback and the journal. Autofit is a render concern and
  // stays here, mirroring the per-op shims the script used to fan out to.
  ipcMain.handle('slides:apply-edit-script', (e, op: ApplyEditScriptOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const ops = mapScriptOps(session.opened, op)
    if (ops.length === 0) return null
    const plan = runTxn(session.opened, { ops, dryRun: true })
    if (plan.failures?.length) return { error: plan.failures[0]!.error }
    pushHistory(session)
    const r = journaledTxn(session, 'script', { ops })
    if (!r.applied) {
      session.undoStack.pop()
      return { error: r.failures?.[0]?.error ?? 'the transaction could not be applied' }
    }
    let rendered = rebuildSlide(session, op.slideIndex)
    for (const { op: o } of r.records ?? []) {
      if (o.op !== 'setText' && o.op !== 'setFont' && o.op !== 'setParagraphFormat') continue
      if (!o.target?.el) continue
      rendered = refitBoxes(session, op.slideIndex, [o.target.el], rendered, {
        ...(o.group ? { groupId: String(o.group) } : {}),
      })
    }
    return rendered ? { slide: rendered } : null
  })
  // ── Single-page generation: a JSON slide spec written by the renderer's LLM call is built
  // directly into a one-slide pptx with pptx-engine primitives — no HTML intermediate.
  // Returns a marker string that slides:land-generated-pages redeems for the bytes.
  ipcMain.handle(
    'slides:local-page-generate',
    async (
      _e,
      op: { specJson: string; defaultFonts?: unknown },
    ): Promise<{ ok: boolean; marker?: string; error?: string; imageFailures?: string[] }> => {
      const parsed = parsePageSpec(String(op?.specJson ?? ''))
      if (!parsed.ok) return { ok: false, error: parsed.error }
      // the fonts of Settings › General, sent only when they apply to this deck
      const roles = parseFontRoles(op?.defaultFonts)
      const spec = roles ? fillMissingRunFonts(parsed.spec, roles) : parsed.spec
      try {
        const started = Date.now()
        const { bytes, imageFailures } = await buildPagePptx(spec, {
          fontMetrics: getFontMetrics(),
          fetchImage: async (url) => {
            const resp = await fetchRemoteImage(url)
            if (!resp || !resp.ok) return null
            const buf = await readBodyCapped(resp, MAX_REMOTE_IMAGE_BYTES)
            const mime = sniffImageMime(buf) ?? resp.headers.get('content-type') ?? ''
            const ext = /png/.test(mime)
              ? 'png'
              : /gif/.test(mime)
                ? 'gif'
                : /webp/.test(mime)
                  ? 'webp'
                  : /bmp/.test(mime)
                    ? 'bmp'
                    : 'jpg'
            return { bytes: buf, ext }
          },
          imageDims: (bytes) => {
            try {
              const s = nativeImage.createFromBuffer(Buffer.from(bytes)).getSize()
              return s.width > 0 && s.height > 0 ? s : null
            } catch {
              return null
            }
          },
        })
        console.log(
          `[local-slide] page generated: bytes=${bytes.length} imageFails=${imageFailures.length} ms=${Date.now() - started}`,
        )
        const dir = join(app.getPath('temp'), 'genoffice-local-pages')
        mkdirSync(dir, { recursive: true })
        const path = join(dir, `${randomUUID()}.pptx`)
        await writeFile(path, bytes)
        issuedCloudPages.add(path)
        return {
          ok: true,
          marker: CLOUD_PAGE_PREFIX + path,
          ...(imageFailures.length ? { imageFailures } : {}),
        }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    'slides:land-generated-pages',
    async (
      e,
      pageMarkers: string[],
      fitWidthPx: number,
      mode?: 'replace' | 'append' | 'replace_at' | 'insert_at',
      atIndex?: number,
      deckName?: string,
    ): Promise<
      | (OpenResult & {
          appendedFrom?: number
          replacedIndex?: number
          insertedIndex?: number
          fallbackReason?: string
          imageFailures?: { page: number; url: string }[]
        })
      | { error: string }
    > => {
      // Every page arrives as a marker (cloudpptx:<path> written by
      // slides:local-page-generate, pointing at a one-slide pptx temp file); this handler only
      // reads and lands the bytes.
      // replace: assemble the whole batch into one multi-page pptx as the new deck base.
      // append/replace_at/insert_at: land the extracted pages as insertSlidePptx ops
      // (earlier pages are untouched; landing shows up in the op journal like any edit).
      const readCloudPage = async (marker: string): Promise<{ bytes: Uint8Array }> => {
        if (!marker.startsWith(CLOUD_PAGE_PREFIX)) throw new Error('expected a cloud page marker')
        const path = marker.slice(CLOUD_PAGE_PREFIX.length)
        if (!issuedCloudPages.has(path)) throw new Error('unknown cloud page marker')
        return { bytes: new Uint8Array(await readFile(path)) }
      }
      const assembleDeck = async (): Promise<{ bytes: Uint8Array }> => {
        const perPage = await Promise.all(pageMarkers.map(readCloudPage))
        const base = await openPptx(perPage[0]!.bytes)
        for (const one of perPage.slice(1)) await mergeSlideFromPptx(base, one.bytes)
        for (const s of base.deck.slides) {
          promoteSlideBackground(s, base.deck.size)
          autofitGeneratedTextBoxes(s)
        }
        return { bytes: await savePptx(base) }
      }

      try {
        // Append: extract only the "new pages" and land them into the existing in-memory
        // deck as one per_op transaction. Already-landed pages stay untouched
        // (O(N) rather than O(N²)); no dependency on stored PageVisualData.
        if (mode === 'append') {
          const existing = sessions.get(e.sender.id)
          if (!existing) {
            return { error: tm('errNoDeckAppend') }
          }
          const opened = existing.opened
          const beforeCount = opened.deck.slides.length
          // Push an undo snapshot: appending is an ordinary edit, ⌘Z should return to the
          // pre-append state (previously the undoStack was simply cleared, making all of the
          // user's prior manual edits non-undoable — inconsistent with replace_at behavior)
          // Extract every page first (pure reads), then land them as insertSlidePptx ops so
          // the journal and undo see generation like any other edit.
          const sources: MergeSlideSource[] = []
          let lastErr: string | undefined
          for (const marker of pageMarkers) {
            try {
              const one = await readCloudPage(marker)
              const source = await extractMergeSlideSource(one.bytes)
              if (source) sources.push(source)
              else lastErr = tm('errMergeFailed')
            } catch (pageErr) {
              lastErr = pageErr instanceof Error ? pageErr.message : String(pageErr)
            }
          }
          let merged = 0
          if (sources.length > 0) {
            pushHistory(existing)
            const r = journaledTxn(existing, 'generate', {
              isolation: 'per_op',
              ops: sources.map((source) => ({ op: 'insertSlidePptx', source })),
            })
            merged = r.records?.length ?? 0
            if (merged === 0) existing.undoStack.pop() // Nothing happened, pop the just-pushed snapshot
            if (!lastErr) lastErr = r.failures?.[0]?.error
          }
          if (merged === 0) {
            return { error: tm('errAppendFailed', { reason: lastErr ?? tm('errUnknown') }) }
          }
          existing.fitWidthPx = fitWidthPx
          nameGeneratedDeck(existing, deckName)
          return {
            path: existing.path,
            slides: buildAllRenderSlides(existing.opened, fitWidthPx),
            size: { cx: existing.opened.deck.size.cx, cy: existing.opened.deck.size.cy },
            defaultFont: deckDefaultFont(existing.opened),
            appendedFrom: beforeCount,
            ...(lastErr && merged < pageMarkers.length
              ? { fallbackReason: tm('errPartialAppend', { reason: lastErr }) }
              : {}),
          }
        }

        // Redo one page in place: the insertSlidePptx op merges the extracted page at the
        // end, moves it to atIndex and drops the displaced old page — one atomic txn, one
        // undo snapshot, so ⌘Z rolls back to the old page.
        if (mode === 'replace_at') {
          const existing = sessions.get(e.sender.id)
          if (!existing) {
            return { error: tm('errNoDeckReplace') }
          }
          const opened = existing.opened
          const total = opened.deck.slides.length
          if (atIndex == null || !Number.isInteger(atIndex) || atIndex < 0 || atIndex >= total) {
            return { error: tm('errIndexRange', { max: total - 1 }) }
          }
          const marker = pageMarkers[0]
          if (!marker || pageMarkers.length !== 1) {
            return { error: tm('errReplaceNeedsOne') }
          }
          const one = await readCloudPage(marker)
          const source = await extractMergeSlideSource(one.bytes)
          if (!source) {
            return { error: tm('errMergeFailed') }
          }
          pushHistory(existing)
          const r = journaledTxn(existing, 'generate', {
            ops: [{ op: 'insertSlidePptx', source, at: atIndex, replace: true }],
          })
          if (!r.applied) {
            existing.undoStack.pop() // The executor already restored the deck
            return { error: r.failures?.[0]?.error ?? tm('errReplaceFailed') }
          }
          existing.fitWidthPx = fitWidthPx
          nameGeneratedDeck(existing, deckName)
          return {
            path: existing.path,
            slides: buildAllRenderSlides(existing.opened, fitWidthPx),
            size: { cx: existing.opened.deck.size.cx, cy: existing.opened.deck.size.cy },
            defaultFont: deckDefaultFont(existing.opened),
            replacedIndex: atIndex,
          }
        }

        // Insert one page at atIndex (later pages shift back): used to regenerate a failed middle
        // page from generate_deck and put it back in place. Same op as replace_at but without
        // dropping an old page; atIndex=total lands at the end without a move.
        if (mode === 'insert_at') {
          const existing = sessions.get(e.sender.id)
          if (!existing) {
            return { error: tm('errNoDeckInsert') }
          }
          const opened = existing.opened
          const total = opened.deck.slides.length
          if (atIndex == null || !Number.isInteger(atIndex) || atIndex < 0 || atIndex > total) {
            return { error: tm('errIndexRange', { max: total }) }
          }
          const marker = pageMarkers[0]
          if (!marker || pageMarkers.length !== 1) {
            return { error: tm('errInsertNeedsOne') }
          }
          const one = await readCloudPage(marker)
          const source = await extractMergeSlideSource(one.bytes)
          if (!source) {
            return { error: tm('errMergeFailed') }
          }
          pushHistory(existing)
          const r = journaledTxn(existing, 'generate', {
            ops: [{ op: 'insertSlidePptx', source, at: atIndex }],
          })
          if (!r.applied) {
            existing.undoStack.pop() // The executor already restored the deck
            return { error: r.failures?.[0]?.error ?? tm('errInsertFailed') }
          }
          existing.fitWidthPx = fitWidthPx
          nameGeneratedDeck(existing, deckName)
          return {
            path: existing.path,
            slides: buildAllRenderSlides(existing.opened, fitWidthPx),
            size: { cx: existing.opened.deck.size.cx, cy: existing.opened.deck.size.cy },
            defaultFont: deckDefaultFont(existing.opened),
            insertedIndex: atIndex,
          }
        }

        // replace mode: assemble the whole batch into one multi-page pptx as the new deck base.
        const { bytes } = await assembleDeck()
        const opened = await openPptx(bytes)
        const replaceSession: Session = {
          path: '',
          opened,
          fitWidthPx,
          undoStack: [],
          redoStack: [],
        }
        const old = sessions.get(e.sender.id)
        carryHistoryForReplacement(old, replaceSession)
        inheritTemplateSelection(old, replaceSession)
        // the same tab's document: an untitled deck keeps its recovery slot
        if (old && !old.path && old.recoveryId) replaceSession.recoveryId = old.recoveryId
        // Re-point windows that shared the old session, or they diverge onto a dead deck
        for (const id of [e.sender.id, ...(old ? attachedIds(old) : [])])
          showDeck(id, replaceSession)
        nameGeneratedDeck(replaceSession, deckName)
        scheduleDeckBroadcast(replaceSession)
        return {
          path: replaceSession.path,
          slides: buildAllRenderSlides(opened, fitWidthPx),
          size: { cx: opened.deck.size.cx, cy: opened.deck.size.cy },
          defaultFont: deckDefaultFont(opened),
        }
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    'slides:new-blank',
    async (e, fitWidthPx: number, size?: unknown, grid?: unknown): Promise<OpenResult> => {
      // the second pane of an untitled deck the shell split (decision 0228): the deck itself,
      // not a new one, as a saved deck's second pane attaches by its path
      const from = sessionShares.get(e.sender.id)
      sessionShares.delete(e.sender.id)
      const shared = from === undefined ? undefined : sessions.get(from)
      if (shared) {
        showDeck(e.sender.id, shared)
        scheduleHistoryNotify(shared)
        return {
          path: shared.path,
          slides: buildAllRenderSlides(shared.opened, fitWidthPx),
          size: { cx: shared.opened.deck.size.cx, cy: shared.opened.deck.size.cy },
          defaultFont: deckDefaultFont(shared.opened),
        }
      }
      const opened = await openPptx(await createBlankPptx({ lang: uiLangTag() }))
      // the renderer's saved default size; anything a .pptx cannot store keeps the template
      const side = (v: unknown): v is number =>
        typeof v === 'number' && Number.isInteger(v) && v >= 914400 && v <= 51206400
      const s = size as { cx?: unknown; cy?: unknown } | undefined
      if (s && side(s.cx) && side(s.cy)) setSlideSize(opened, s.cx, s.cy)
      const g = grid as { snapToGrid?: unknown; gridSpacingEmu?: unknown } | undefined
      if (g && typeof g.snapToGrid === 'boolean' && typeof g.gridSpacingEmu === 'number')
        setViewSettings(opened, { snapToGrid: g.snapToGrid, gridSpacing: g.gridSpacingEmu })
      showDeck(e.sender.id, { path: '', opened, fitWidthPx, undoStack: [], redoStack: [] })
      scheduleHistoryNotify(sessions.get(e.sender.id)!)
      return {
        path: '',
        slides: buildAllRenderSlides(opened, fitWidthPx),
        size: { cx: opened.deck.size.cx, cy: opened.deck.size.cy },
        defaultFont: deckDefaultFont(opened),
      }
    },
  )

  ipcMain.handle('slides:add-element', (e, op: AddElementOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const paragraphs: Paragraph[] | undefined = op.paragraphs?.length
      ? (op.paragraphs as Paragraph[])
      : op.text
        ? op.text.split('\n').map((line) => ({ runs: [{ text: line }] }))
        : undefined
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addElement',
          target: { slide: op.slideIndex },
          kind: op.kind,
          offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
          ...(paragraphs ? { paragraphs } : {}),
          ...(op.fillColor ? { fill: op.fillColor } : {}),
          ...(op.stroke
            ? {
                stroke: {
                  color: op.stroke.color,
                  widthEmu: Math.round(op.stroke.widthPt * EMU_PER_PT),
                },
              }
            : {}),
          ...(op.bodyPr ? { bodyPr: op.bodyPr } : {}),
        },
      ],
    })
    if (!r) return null
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  /** The op for an object drawn in the pixels of the canvas. */
  const insertObjectOp = (
    session: Session,
    slide: Slide,
    drawn: MasterInsertObjectOp,
    target: OpTarget,
  ): Op => {
    const scale = drawn.fitWidthPx / (session.opened.deck.size.cx / EMU_PER_PX_96)
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const { kind, name, flipH, flipV, wrap } = drawn
    const offset = {
      x: toEmu(drawn.xPx),
      y: toEmu(drawn.yPx),
      cx: toEmu(drawn.wPx),
      cy: toEmu(drawn.hPx),
    }
    const box = kind === 'textbox' ? newObject(session.opened, slide, { kind, offset, wrap }) : null
    return {
      op: 'insertObject',
      target,
      kind,
      offset: box ? fitNewBox(session, box) : offset,
      ...(name ? { name } : {}),
      ...(flipH ? { flipH } : {}),
      ...(flipV ? { flipV } : {}),
      ...(wrap ? { wrap } : {}),
    }
  }

  ipcMain.handle('slides:insert-object', (e, op: InsertObjectOp) => {
    const session = sessions.get(e.sender.id)
    const at = session?.opened.deck.slides[op.slideIndex]
    if (!session || !at) return null
    const r = sessionTxn(session, {
      ops: [insertObjectOp(session, at, op, { slide: op.slideIndex })],
    })
    const slide = r && rebuildSlide(session, op.slideIndex)
    return slide ? { slide, sourceId: r.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:new-object-look', (e, slideIndex: number | null, kind: string) => {
    const session = sessions.get(e.sender.id)
    const slide =
      slideIndex == null ? session?.masterEdit?.slide : session?.opened.deck.slides[slideIndex]
    if (!session || !slide) return null
    const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }
    const el = newObject(session.opened, slide, { kind, offset })
    if (!el) return null
    const alone = { ...slide, elements: [el], decorations: [] }
    const { nodes } = buildRenderSlide(alone, session.opened.deck.size, {
      fitWidthPx: session.fitWidthPx,
      media: makeMediaResolver(session.opened, slide.path),
      metrics: getFontMetrics(session.opened),
    })
    return nodes[0]?.type === 'shape' ? nodes[0] : null
  })

  ipcMain.handle('slides:set-object-default', (e, slideIndex: number, sourceId: string) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const target = { slide: slideIndex, el: sourceId }
    if (!sessionTxn(session, { ops: [{ op: 'setObjectDefault', target }] })) return false
    markMetaDirty(session)
    return true
  })

  ipcMain.handle('slides:insert-equation', (e, op: InsertEquationOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const scale = op.fitWidthPx / (session.opened.deck.size.cx / EMU_PER_PX_96)
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'insertEquation',
          target: { slide: op.slideIndex },
          latex: op.latex,
          box: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
        },
      ],
    })
    if (!r) return null
    const sourceId = r.records![0]!.created![0]!
    const drawn = rebuildSlide(session, op.slideIndex)
    // PowerPoint fits the box to the equation and leaves it centred where the box was asked for
    refitBoxes(session, op.slideIndex, [sourceId], drawn)
    const el = session.opened.deck.slides[op.slideIndex]?.elements.find((x) =>
      matchesElementRef(x, sourceId),
    )
    if (el) {
      const { offset } = el.transform
      const x = Math.round(toEmu(op.xPx + op.wPx / 2) - offset.cx / 2)
      const y = Math.round(toEmu(op.yPx + op.hPx / 2) - offset.cy / 2)
      el.transform = { ...el.transform, offset: { ...offset, x, y } }
      el.dirtyTransform = true
    }
    const slide = rebuildSlide(session, op.slideIndex)
    return slide ? { slide, sourceId } : null
  })

  ipcMain.handle('slides:equation-latex', (e, at: EquationRef) => {
    const slide = sessions.get(e.sender.id)?.opened.deck.slides[at.slideIndex]
    if (!slide) return null
    const el = at.groupId
      ? findGroupChild(slide, at.groupId, resolveGroupChildId(slide, at.groupId, at.sourceId))
          ?.child
      : slide.elements.find((x) => matchesElementRef(x, at.sourceId))
    const text = at.cell
      ? (el as TableElement | undefined)?.rows?.[at.cell.row]?.[at.cell.col]?.text
      : (el as TextElement | undefined)?.text
    const run = text?.paragraphs[at.para]?.runs[at.run]
    return run?.rawXml ? equationLatex(run) : null
  })

  // Shim over the canonical op (see @genoffice/pptx-ops): the op owns validation/mutation/journal;
  // the shim keeps session lookup, undo bookkeeping, and RenderSlide rebuilding.
  ipcMain.handle('slides:delete-element', (e, op: DeleteElementOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      ops: [{ op: 'deleteElement', target: { slide: op.slideIndex, el: op.sourceId } }],
    })
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  // Whole-selection delete as one undo step. per_op mirrors the old per-element
  // loop: an id that already vanished is skipped instead of aborting the rest.
  ipcMain.handle('slides:delete-elements', (e, op: DeleteElementsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !op.sourceIds.length) return null
    const r = sessionTxn(session, {
      isolation: 'per_op',
      ops: op.sourceIds.map((id) => ({
        op: 'deleteElement' as const,
        target: { slide: op.slideIndex, el: id },
      })),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // pt→EMU/angle conversion is surface translation and stays here
  const strokePatch = (stroke: StrokeEdit | null) => {
    const { widthPt, gradient, ...asIs } = stroke ?? {}
    return (
      stroke && {
        ...asIs,
        ...(widthPt !== undefined ? { widthEmu: Math.round(widthPt * EMU_PER_PT) } : {}),
        ...(gradient
          ? { gradient: { stops: gradient.stops, angle: Math.round(gradient.angleDeg * 60000) } }
          : {}),
      }
    )
  }

  // Shim over the canonical setStroke op; validation/mutation/journal live in the op.
  ipcMain.handle('slides:edit-stroke', (e, op: EditStrokeOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      ops: [
        {
          op: 'setStroke',
          target: { slide: op.slideIndex, el: op.sourceId },
          stroke: strokePatch(op.stroke),
          ...(op.groupId ? { group: op.groupId } : {}),
          ...(op.smartArtNode ? { node: op.smartArtNode } : {}),
        },
      ],
    })
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  // Mirror elements across their own axis: flipH/flipV is the only way to
  // point an arrow the other way — rotation cannot express a single-axis mirror
  ipcMain.handle('slides:flip-elements', (e, op: FlipElementOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'flipElements',
          target: { slide: op.slideIndex },
          els: op.sourceIds,
          axis: op.axis,
          ...(op.groupId ? { group: op.groupId } : {}),
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  const srcRectOps = (
    session: Session,
    slideIndex: number,
    fitWidthPx: number | undefined,
    items: EditPictureSrcRectsOp['items'],
  ): TxnRequest['ops'] => {
    const scale = fitWidthPx ? fitWidthPx / (session.opened.deck.size.cx / EMU_PER_PX_96) : 0
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    return items.flatMap((item): TxnRequest['ops'] => {
      const target = { slide: slideIndex, el: item.sourceId }
      const box =
        item.boxPx && scale
          ? {
              x: toEmu(item.boxPx.x),
              y: toEmu(item.boxPx.y),
              cx: toEmu(item.boxPx.w),
              cy: toEmu(item.boxPx.h),
            }
          : null
      if (!item.groupId) {
        return [{ op: 'setPictureSrcRect', target, srcRect: item.srcRect, ...(box ? { box } : {}) }]
      }
      // a member: crop and frame go into its own bytes inside the group, the frame in its own axes
      return [
        {
          op: 'setPictureSrcRect',
          target,
          group: item.groupId,
          srcRect: item.srcRect,
          ...(item.frame ? { frame: item.frame } : {}),
        },
      ]
    })
  }

  ipcMain.handle('slides:edit-picture-src-rect', (e, op: EditPictureSrcRectOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: srcRectOps(session, op.slideIndex, op.fitWidthPx, [op]),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:edit-picture-src-rects', (e, op: EditPictureSrcRectsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !Array.isArray(op.items) || op.items.length === 0) return null
    const r = sessionTxn(session, {
      ops: srcRectOps(session, op.slideIndex, op.fitWidthPx, op.items),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // Both reparse the slide, so the answer names the object's new id
  const reparsedEdit = (
    e: Electron.IpcMainInvokeEvent,
    slideIndex: number,
    op: TxnRequest['ops'][number],
  ) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, { ops: [op] })
    const rebuilt = r && rebuildSlide(session, slideIndex)
    return rebuilt
      ? { slide: rebuilt, sourceId: (r.records![0]!.after as { elementId: string }).elementId }
      : null
  }
  ipcMain.handle('slides:format-picture', (e, op: FormatPictureOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    let patch = op.patch
    if (op.sizeFromImage && patch.size) {
      const { opened } = session
      const el = opened.deck.slides[op.slideIndex]?.elements.find((x) => x.id === op.sourceId)
      const natural =
        el?.type === 'picture'
          ? pictureNaturalSize(opened.archive.readBytes(el.mediaRef), (bytes) => {
              try {
                const s = nativeImage.createFromBuffer(Buffer.from(bytes)).getSize()
                return s.width > 0 && s.height > 0 ? s : null
              } catch {
                return null
              }
            })
          : null
      if (natural) {
        const cy = Math.round((patch.size.cx * natural.height) / natural.width)
        patch = { ...patch, size: { cx: patch.size.cx, cy } }
      }
    }
    const targets = op.targets ?? [{ sourceId: op.sourceId }]
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'formatPicture',
          target: { slide: op.slideIndex, el: targets[0]!.sourceId },
          targets: targets.map((t) => ({
            el: t.sourceId,
            ...(t.groupId ? { group: t.groupId } : {}),
            ...(t.baked ? { baked: t.baked } : {}),
            ...(t.imageEffects !== undefined ? { imageEffects: t.imageEffects } : {}),
          })),
          patch,
        },
      ],
    })
    const rebuilt = r && rebuildSlide(session, op.slideIndex)
    if (!rebuilt) return null
    const after = r.records![0]!.after as {
      elementId: string
      targets: Array<{ elementId: string; groupId?: string }>
    }
    return {
      slide: rebuilt,
      sourceId: after.elementId,
      targets: after.targets.map((t) => ({
        sourceId: t.elementId,
        ...(t.groupId ? { groupId: t.groupId } : {}),
      })),
    }
  })
  // The image a picture's effects are worked out from, and the effects it has now
  ipcMain.handle('slides:picture-effect-source', (e, op: PictureTargetRef) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[op.slideIndex]
    if (!session || !slide) return null
    const el = op.groupId
      ? findGroupMember(slide, op.groupId, op.sourceId)?.chain.at(-1)
      : slide.elements.find((x) => x.id === op.sourceId)
    if (!el || el.type !== 'picture') return null
    const base = pictureEffectBase(el)
    const bytes = session.opened.archive.readBytes(base.path)
    const ext = base.path.split('.').pop()!.toLowerCase()
    if (!bytes || !isSupportedImageExt(ext)) return null
    return {
      base64: Buffer.from(bytes).toString('base64'),
      ext,
      effects: base.burnIn ? null : (el.imgEffects ?? null),
    }
  })
  ipcMain.handle('slides:compress-pictures', (e, op: CompressPicturesOp) => {
    const session = sessions.get(e.sender.id)
    const me = session?.masterEdit
    if (!session) return null
    const { opened } = session
    // the open master is a live model: the swaps land on it, so its ids stay
    const partOf = (partPath: string, page: boolean) => {
      const slide = me?.partPath === partPath ? me.slide : parseMasterPart(opened.archive, partPath)
      if (!slide) return []
      const { elements, bodyPrefix, background } = slide
      return [{ part: partPath, slide, elements, ...(page ? { bodyPrefix, background } : {}) }]
    }
    const handout = pageMasterPath(opened.archive, 'handout')
    // the whole file takes its layouts, slide masters and handout master too; never the notes master
    const parts = op.sourceIds
      ? me
        ? partOf(me.partPath, true)
        : []
      : [
          ...listMasterParts(opened.archive).flatMap((p) => partOf(p.partPath, true)),
          ...(handout ? partOf(handout, false) : []),
        ]
    const { ops, before, after } = compressOps(
      [...opened.deck.slides, ...parts],
      (path) => opened.archive.readBytes(path),
      {
        ...op,
        // in Slide Master view the selection is on the open layout or master
        ...(me ? { slideIndex: opened.deck.slides.length } : {}),
        pageSize: opened.deck.size,
      },
      {
        size: (bytes) => {
          const image = nativeImage.createFromBuffer(Buffer.from(bytes))
          return image.isEmpty() ? null : image.getSize()
        },
        dpi: (bytes) => imageDpiFromBytes(bytes),
        opaque: (bytes) => {
          const bgra = nativeImage.createFromBuffer(Buffer.from(bytes)).toBitmap()
          for (let i = 3; i < bgra.length; i += 4) if (bgra[i] !== 255) return false
          return bgra.length > 0
        },
        render: (bytes, plan, quality) => {
          let image = nativeImage.createFromBuffer(Buffer.from(bytes))
          if (plan.crop) image = image.crop(plan.crop)
          image = image.resize({ ...plan.size, quality: 'best' })
          return new Uint8Array(quality === null ? image.toPNG() : image.toJPEG(quality))
        },
      },
    )
    if (!ops.length) return { changed: 0, savedBytes: 0, slides: null }
    // the ops name elements by the ids of this parse, so the same models take them
    const touched = new Map(
      parts
        .filter((p) => ops.some((o) => 'part' in o.target && o.target.part === p.part))
        .map((p) => [p.part, p.slide] as const),
    )
    const r = sessionTxn(session, { ops, ...(touched.size ? { parts: touched } : {}) })
    if (!r) return null
    if (touched.size) markMetaDirty(session)
    const master = me
      ? listMasterParts(session.opened.archive).flatMap((p) => {
          const slide =
            p.partPath === me.partPath
              ? me.slide
              : parseMasterPart(session.opened.archive, p.partPath)
          if (!slide) return []
          const rendered = buildRenderSlide(slide, session.opened.deck.size, {
            fitWidthPx: session.fitWidthPx,
            media: makeMediaResolver(session.opened),
            metrics: getFontMetrics(),
            now: new Date(),
          })
          return [{ partPath: p.partPath, slide: rendered }]
        })
      : undefined
    return {
      changed: ops.length,
      savedBytes: Math.max(0, before - after),
      slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
      ...(touched.size ? { reparsed: true } : {}),
      ...(master ? { master } : {}),
    }
  })
  ipcMain.handle('slides:get-alt-text', (e, op: { slideIndex: number; sourceId: string }) => {
    const el = sessions
      .get(e.sender.id)
      ?.opened.deck.slides[op.slideIndex]?.elements.find((x) => x.id === op.sourceId)
    return el ? spokenAltText(el) : ''
  })

  ipcMain.handle('slides:set-alt-text', (e, op: SetAltTextOp) =>
    reparsedEdit(e, op.slideIndex, {
      op: 'setElementAltText',
      target: { slide: op.slideIndex, el: op.sourceId },
      ...(op.decorative === undefined ? {} : { decorative: op.decorative }),
      ...(op.decorative ? {} : { text: op.text }),
    }),
  )
  ipcMain.handle('slides:group-elements', (e, op: GroupElementsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [{ op: 'groupElements', target: { slide: op.slideIndex }, els: op.sourceIds }],
    })
    if (!r) return null
    const renderSlide = rebuildSlide(session, op.slideIndex)
    return renderSlide ? { slide: renderSlide, groupId: r.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:ungroup-element', (e, op: UngroupElementOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [{ op: 'ungroupElement', target: { slide: op.slideIndex, el: op.sourceId } }],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // Shim over the canonical setBackground op (one slide per op; apply-to-all fans out;
  // the full-bleed backdrop repaint lives in the op). File dialogs stay here.
  ipcMain.handle('slides:edit-background', async (e, op: EditBackgroundOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slides = session.opened.deck.slides
    const before = slides.map((s) => s.path)
    const targets = op.slideIndex === -1 ? slides : [slides[op.slideIndex]].filter(Boolean)
    if (targets.length === 0) return null

    if (op.kind === 'image') {
      let source: { bytes: Uint8Array; ext: string } | { mediaPath: string }
      if (op.pick !== false) {
        const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
          title: tm('dlgInsertImage'),
          properties: ['openFile' as const],
          filters: [
            {
              name: tm('filterImages'),
              extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'],
            },
          ],
        })
        if (r.canceled || !r.filePaths[0]) return null
        const bytes = await readFile(r.filePaths[0])
        source = {
          bytes: new Uint8Array(bytes),
          ext: r.filePaths[0].split('.').pop()!.toLowerCase(),
        }
      } else {
        // Reuse an already-landed background image (mode change / apply-to-all)
        const src = slides[op.sourceSlideIndex ?? op.slideIndex]
        if (src?.background?.type !== 'image') return null
        source = { mediaPath: src.background.mediaRef }
      }
      pushHistory(session)
      // The picked bytes land as one media part; further slides only add a rel to it
      // (each op reports the landed media path, threaded into the next op's source)
      let landed: string | null = null
      for (const [i, s] of slides.entries()) {
        if (!targets.includes(s)) continue
        const r = journaledTxn(session, 'edit', {
          ops: [
            {
              op: 'setBackground',
              target: { slide: i },
              kind: 'image',
              source: landed ? { mediaPath: landed } : source,
              tile: op.mode === 'tile',
            },
          ],
        })
        if (r.applied) {
          const used = (r.records![0]!.after as { mediaPath?: string } | undefined)?.mediaPath
          if (used) landed = used
        }
      }
      if (!landed) {
        session.undoStack.pop()
        return null
      }
    } else {
      const common: Record<string, unknown> =
        op.kind === 'solid'
          ? { kind: 'solid', ...(op.scheme ? { scheme: op.scheme } : { color: op.color }) }
          : op.kind === 'gradient'
            ? {
                kind: 'gradient',
                from: op.from,
                to: op.to,
                ...(op.angleDeg !== undefined ? { angleDeg: op.angleDeg } : {}),
                ...(op.radial ? { radial: true } : {}),
              }
            : op.kind === 'pattern'
              ? { kind: 'pattern', pattern: op.pattern, fg: op.fg, bg: op.bg }
              : op.kind === 'reset'
                ? { kind: 'reset' }
                : { kind: 'graphics', hidden: op.hidden }
      pushHistory(session)
      const r = journaledTxn(session, 'edit', {
        ops: slides
          .map((s, i) => ({ s, i }))
          .filter(({ s }) => targets.includes(s))
          .map(({ i }) => ({ op: 'setBackground', target: { slide: i }, ...common })),
      })
      if (!r.applied) {
        session.undoStack.pop()
        return null
      }
    }
    session.fitWidthPx = op.fitWidthPx
    return buildSlideUpdate(
      session,
      before,
      targets.map((s) => slides.indexOf(s)),
    )
  })

  ipcMain.handle('slides:edit-image-fill', async (e, op: EditFillImageOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide || op.targets.length === 0) return null
    let bytes: Uint8Array
    let ext: string
    if (op.source) {
      // bundled texture preset: bytes shipped inline, no picker
      bytes = new Uint8Array(Buffer.from(op.source.base64, 'base64'))
      ext = op.source.ext.toLowerCase()
    } else {
      const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
        title: tm('dlgInsertImage'),
        properties: ['openFile' as const],
        filters: [
          {
            name: tm('filterImages'),
            extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'],
          },
        ],
      })
      if (r.canceled || !r.filePaths[0]) return null
      bytes = new Uint8Array(await readFile(r.filePaths[0]))
      ext = r.filePaths[0].split('.').pop()!.toLowerCase()
    }
    pushHistory(session)
    // The picked bytes land as one media part; further targets only add rels to it
    // (each op reports the landed media path, threaded into the next op's source)
    let landed: string | null = null
    let applied = 0
    for (const target of op.targets) {
      const r = journaledTxn(session, 'edit', {
        ops: [
          {
            op: 'setImageFill',
            target: { slide: op.slideIndex, el: target.sourceId },
            source: landed ? { mediaPath: landed } : { bytes, ext },
            tile: op.mode === 'tile',
            ...(target.groupId ? { group: target.groupId } : {}),
          },
        ],
      })
      if (r.applied) {
        applied += 1
        const used = (r.records![0]!.after as { mediaPath?: string } | undefined)?.mediaPath
        if (used) landed = used
      }
    }
    if (!applied) {
      session.undoStack.pop()
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  // Replace picture: the renderer swaps the bytes in place through replacePictureBytes
  ipcMain.handle('slides:pick-picture-file', async () => {
    const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
      title: tm('dlgReplacePicture'),
      properties: ['openFile' as const],
      filters: [
        {
          name: tm('filterImages'),
          extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'],
        },
      ],
    })
    if (r.canceled || !r.filePaths[0]) return null
    const filePath = r.filePaths[0]
    return {
      base64: (await readFile(filePath)).toString('base64'),
      ext: filePath.split('.').pop()!.toLowerCase(),
    }
  })
  ipcMain.handle('slides:insert-image', async (e, slideIndex: number, fitWidthPx: number) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[slideIndex]
    if (!slide) return null
    const parent = dialogParent()
    const options = {
      title: tm('dlgInsertImage'),
      properties: ['openFile' as const],
      filters: [
        {
          name: tm('filterImages'),
          extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'],
        },
      ],
    }
    const r = await showOpenDialogWithMemory(dialog, parent, options)
    if (r.canceled || !r.filePaths[0]) return null
    const filePath = r.filePaths[0]
    const bytes = await readFile(filePath)
    const ext = filePath.split('.').pop()!.toLowerCase()

    const deckSize = session.opened.deck.size
    let natural: { width: number; height: number } | null = null
    if (ext === 'tif' || ext === 'tiff') {
      const decoded = tiffToPng(new Uint8Array(bytes))
      if (decoded) natural = { width: decoded.width, height: decoded.height }
    } else {
      const img = nativeImage.createFromPath(filePath)
      if (!img.isEmpty()) natural = img.getSize()
    }
    const offset = pictureFrame(
      { width: deckSize.cx, height: deckSize.cy },
      natural,
      imageDpiFromBytes(new Uint8Array(bytes)),
      DEFAULT_PICTURE_DPI,
    )

    const txn = sessionTxn(session, {
      ops: [
        {
          op: 'addPicture',
          target: { slide: slideIndex },
          bytes: new Uint8Array(bytes),
          ext,
          offset,
        },
      ],
    })
    if (!txn) return { error: 'unsupported' as const, ext }
    session.fitWidthPx = fitWidthPx
    const rebuilt = rebuildSlide(session, slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: txn.records![0]!.created![0]! } : null
  })

  // Shim over the canonical setFill op: gradient normalization is surface translation
  // and stays here; validation/mutation/journal live in the op.
  ipcMain.handle('slides:edit-fill', (e, op: EditFillOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const fill = fillPatch(op.fill)
    pushHistory(session)
    const r = journaledTxn(session, 'edit', {
      ops: [
        {
          op: 'setFill',
          target: { slide: op.slideIndex, el: op.sourceId },
          fill,
          ...(op.groupId ? { group: op.groupId } : {}),
          ...(op.smartArtNode ? { node: op.smartArtNode } : {}),
        },
      ],
    })
    if (!r.applied) {
      session.undoStack.pop()
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  ipcMain.handle('slides:add-slide', (e, op: AddSlideOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'duplicateSlide',
          target: { slide: op.sourceIndex },
          ...(op.clearText ? { clearText: true } : {}),
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      index: op.sourceIndex + 1,
    }
  })

  // App-wide, so a slide copied in one tab can be pasted into another deck.
  ipcMain.handle('slides:copy-slides', (e, op: CopySlidesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !op.slideIndexes.length) return false
    const bundles: SlideBundle[] = []
    for (const i of op.slideIndexes) {
      const bundle = copySlide(session.opened, i)
      if (!bundle) return false
      bundles.push(bundle)
    }
    const pngs = op.pngs?.length === bundles.length ? op.pngs : undefined
    copy(() => (slideClipboard = { bundles, ...(pngs ? { pngs } : {}) }))
    // Marker so plain ⌘V knows the latest copy was a slide (element copies / external copies overwrite it)
    clipboard.writeBuffer('io.genoffice.slides.slide', Buffer.from('1'))
    return true
  })

  ipcMain.handle('slides:has-slide-clipboard', () => slideClipboard !== null)

  // Several copied slides paste in order; 'picture' mode stacks every bitmap on the anchor slide.
  const performSlidePaste = (
    session: Session,
    op: PasteSlideOp,
    before = session.opened.deck.slides.map((s) => s.path),
    restored: number[] = [],
  ): PasteSlideResult | null => {
    if (!slideClipboard) return null
    const picture = op.mode === 'picture'
    const { bundles, pngs } = slideClipboard
    if (picture && !pngs) return null
    const r = journaledTxn(session, 'edit', {
      ops: bundles.map((bundle, j) => ({
        op: 'pasteSlide',
        afterIndex: picture ? op.afterIndex : op.afterIndex + j,
        mode: op.mode,
        ...(picture ? { png: pngs![j] } : { bundle }),
      })),
    })
    if (!r.applied) return null
    const rec = r.records![0]!
    session.fitWidthPx = op.fitWidthPx
    // Pasted slides are parsed fresh, so no element dirty flag is set: flag the
    // session here or the paste is invisible to the close guard and autosave.
    // repaste-slide re-runs this after restoring a snapshot that cleared the flag.
    markMetaDirty(session)
    const created = r.records!.flatMap((x) => x.created ?? [])
    const index = (rec.after as { index: number }).index
    return {
      ...buildSlideUpdate(session, before, [
        ...restored,
        ...Array.from({ length: picture ? 1 : bundles.length }, (_, j) => index + j),
      ]),
      index,
      count: picture ? 0 : bundles.length,
      ...(created.length ? { sourceIds: created } : {}),
    }
  }

  ipcMain.handle('slides:paste-slide', (e, op: PasteSlideOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !slideClipboard) return null
    pushHistory(session)
    const r = performSlidePaste(session, op)
    if (!r) {
      session.undoStack.pop()
      return null
    }
    lastSlidePaste.set(e.sender.id, {
      afterIndex: op.afterIndex,
      undoLen: session.undoStack.length,
      changed: op.mode === 'picture' ? [r.index] : [],
    })
    return r
  })

  // Paste-options floater: undo the just-completed paste and redo it with another
  // mode. Refused when anything (edits, ⌘Z) touched the deck in between.
  ipcMain.handle('slides:repaste-slide', (e, op: RepasteSlideOp) => {
    const session = sessions.get(e.sender.id)
    const rec = lastSlidePaste.get(e.sender.id)
    if (!session || !slideClipboard || !rec) return null
    if (session.undoStack.length !== rec.undoLen) return null
    const snap = session.undoStack.pop()
    if (!snap) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    restoreSnapshot(session, snap)
    pushHistory(session)
    const r = performSlidePaste(
      session,
      {
        afterIndex: rec.afterIndex,
        fitWidthPx: op.fitWidthPx,
        mode: op.mode,
      },
      before,
      rec.changed,
    )
    if (!r) {
      session.undoStack.pop()
      return null
    }
    rec.undoLen = session.undoStack.length
    rec.changed = op.mode === 'picture' ? [r.index] : []
    return r
  })

  ipcMain.handle('slides:add-blank-slide', (e, op: AddBlankSlideOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: [
        { op: 'addBlankSlide', target: { slide: op.sourceIndex } },
        // ops are validated against the pre-transaction deck, so move the existing
        // source slide down past the new one rather than targeting the new index
        ...(op.before
          ? [{ op: 'moveSlide', target: { slide: op.sourceIndex }, to: op.sourceIndex + 1 }]
          : []),
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    // Always: the blank slide is parsed fresh, so neither structureDirty nor an
    // element dirty flag is set and the insert would otherwise be unsaveable.
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      index: op.before ? op.sourceIndex : op.sourceIndex + 1,
    }
  })

  // 'builtin:<key>' virtual paths get injected into the package on first use
  const resolveLayoutPath = (session: Session, layoutPath?: string): string | undefined => {
    if (!layoutPath?.startsWith(BUILTIN_LAYOUT_PREFIX)) return layoutPath
    return (
      ensureBuiltinLayout(
        session.opened.archive,
        session.opened.deck.size,
        layoutPath.slice(BUILTIN_LAYOUT_PREFIX.length),
      ) ?? undefined
    )
  }

  ipcMain.handle('slides:add-slide-with-layout', (e, op: AddSlideWithLayoutOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    // 'builtin:' resolution may inject a layout part — do it before the undo snapshot
    // is taken so a failed insert still rolls back to a consistent package
    pushHistory(session)
    const layoutPath = resolveLayoutPath(session, op.layoutPath)
    const r = layoutPath
      ? journaledTxn(session, 'edit', {
          ops: [{ op: 'addSlideWithLayout', target: { slide: op.sourceIndex }, layoutPath }],
        })
      : null
    if (!r?.applied) {
      session.undoStack.pop()
      return null
    }
    session.fitWidthPx = op.fitWidthPx
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      index: op.sourceIndex + 1,
    }
  })

  ipcMain.handle('slides:get-layouts', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const layouts = listSlideLayouts(session.opened.archive)
    // Decks whose own layouts carry no placeholders (AI-generated single blank layout)
    // get the built-in standard set, injected into the package on first use
    if (shouldOfferBuiltinLayouts(layouts)) {
      layouts.push(
        ...builtinLayoutInfos(session.opened.deck.size, new Set(layouts.map((l) => l.name))),
      )
    }
    return { layouts, size: { ...session.opened.deck.size } }
  })

  ipcMain.handle('slides:edit-picture-opacity', (e, op: EditPictureOpacityOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setPictureOpacity',
          target: { slide: op.slideIndex, el: op.sourceId },
          opacity: op.opacity,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:set-slide-size', (e, op: SetSlideSizeOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, { ops: [{ op: 'setSlideSize', cx: op.cx, cy: op.cy }] })
    if (!r) return null
    markMetaDirty(session)
    return buildAllRenderSlides(session.opened, session.fitWidthPx)
  })

  ipcMain.handle('slides:get-slide-size', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? { ...session.opened.deck.size } : null
  })

  ipcMain.handle('slides:set-slide-layout', (e, op: SetSlideLayoutOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    pushHistory(session)
    const layoutPath = resolveLayoutPath(session, op.layoutPath)
    // A named layout that fails to resolve is an error; an absent layoutPath means reset
    const r =
      op.layoutPath && !layoutPath
        ? null
        : journaledTxn(session, 'edit', {
            ops: [
              {
                op: 'setSlideLayout',
                target: { slide: op.slideIndex },
                ...(layoutPath ? { layoutPath } : {}),
              },
            ],
          })
    if (!r?.applied) {
      session.undoStack.pop()
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  ipcMain.handle('slides:find-replace', (e, op: FindReplaceOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'findReplace',
          find: op.find,
          replace: op.replace,
          matchCase: op.matchCase,
          firstOnly: op.firstOnly,
          slideIndex: op.slideIndex,
          elementId: op.elementId,
        },
      ],
    })
    if (!r) return { count: 0, update: null }
    const { count, changedSlides } = r.records![0]!.after as {
      count: number
      changedSlides: number[]
    }
    return { count, update: buildSlideUpdate(session, before, changedSlides) }
  })

  ipcMain.handle('slides:delete-slide', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, { ops: [{ op: 'deleteSlide', target: { slide: slideIndex } }] })
    if (!r) return null
    markMetaDirty(session)
    return buildSlideUpdate(session, before)
  })

  // Highest index first: every op is validated against the pre-transaction deck
  // and applied in sequence, so the remaining indexes stay valid.
  ipcMain.handle('slides:delete-slides', (e, op: DeleteSlidesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const indexes = [...new Set(op.slideIndexes)].sort((a, b) => b - a)
    if (!indexes.length || indexes.length >= session.opened.deck.slides.length) return null
    const r = sessionTxn(session, {
      ops: indexes.map((i) => ({ op: 'deleteSlide' as const, target: { slide: i } })),
    })
    if (!r) return null
    markMetaDirty(session)
    return buildSlideUpdate(session, before)
  })

  ipcMain.handle('slides:duplicate-slides', (e, op: DuplicateSlidesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const steps = planSlideDuplicates(op.slideIndexes)
    if (!steps.length) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: steps.map((st) =>
        'duplicate' in st
          ? { op: 'duplicateSlide' as const, target: { slide: st.duplicate } }
          : { op: 'moveSlide' as const, target: { slide: st.from }, to: st.to },
      ),
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    // Not just for multi-slide plans: a single duplicate is parsed fresh too and
    // would otherwise leave the deck changed but reported clean.
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      index: Math.max(...op.slideIndexes) + 1,
    }
  })

  ipcMain.handle('slides:set-slides-hidden', (e, op: SetSlidesHiddenOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !op.slideIndexes.length) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: op.slideIndexes.map((i) => ({
        op: 'setHidden' as const,
        target: { slide: i },
        hidden: op.hidden,
      })),
    })
    return r ? buildSlideUpdate(session, before, op.slideIndexes) : null
  })

  ipcMain.handle('slides:edit-table-cell', (e, op: EditTableCellOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTableCell',
          target: { slide: op.slideIndex, el: op.sourceId },
          row: op.row,
          col: op.col,
          paragraphs: op.paragraphs,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:table-structure', (e, op: TableStructureIpcOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'tableStructure',
          target: { slide: op.slideIndex, el: op.sourceId },
          kind: op.kind,
          index: op.index,
          ...(op.before ? { before: true } : {}),
        },
      ],
    })
    if (!r) return null
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt
      ? { slide: rebuilt, sourceId: (r.records![0]!.after as { elementId: string }).elementId }
      : null
  })

  ipcMain.handle('slides:set-table-row-height', (e, op: SetTableRowHeightOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTableRowHeight',
          target: { slide: op.slideIndex, el: op.sourceId },
          row: op.row,
          hEmu: (op.hPx / scale) * EMU_PER_PX_96,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:set-table-cell-anchor', (e, op: SetTableCellAnchorOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTableCellAnchor',
          target: { slide: op.slideIndex, el: op.sourceId },
          row: op.row,
          col: op.col,
          anchor: op.anchor,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle(
    'slides:set-table-cell-vert',
    (e, op: Parameters<SlidesApi['setTableCellVert']>[0]) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const r = sessionTxn(session, {
        ops: [
          {
            op: 'setTableCellTextDirection',
            target: { slide: op.slideIndex, el: op.sourceId },
            cells: op.cells,
            vert: op.vert,
          },
        ],
      })
      return r ? rebuildSlide(session, op.slideIndex) : null
    },
  )

  ipcMain.handle('slides:edit-chart', async (e, op: EditChartOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return null
    // A reparse regenerates element ids: look up the new id by element index (a member by its
    // place in its group); the renderer uses it to keep the selection
    const elIdx = slide.elements.findIndex((el) => matchesElementRef(el, op.groupId ?? op.sourceId))
    const top = slide.elements[elIdx]
    const place = op.groupId && top ? memberPlace(top, op.sourceId) : []
    if (!top || !place) return null
    const at = (el: SlideElement | undefined): SlideElement | undefined =>
      place.reduce((m, i) => (m as { children?: SlideElement[] } | undefined)?.children?.[i], el)
    // Confirm before the first edit of a chart from an imported file: editing rebuilds it from the template,
    // and unmodeled fine-grained formatting (number formats/trendlines/error bars/per-point styles) is lost
    const chartEl = at(top) as { type?: string; descr?: string } | undefined
    if (chartEl?.type === 'chart' && chartEl.descr !== 'aislides-chart') {
      const parent = dialogParent()
      const options = {
        type: 'warning' as const,
        buttons: [tm('chartSimplifyOk'), tm('btnCancel')],
        defaultId: 0,
        cancelId: 1,
        message: tm('chartSimplifyTitle'),
        detail: tm('chartSimplifyBody'),
      }
      const r = parent
        ? await dialog.showMessageBox(parent, options)
        : await dialog.showMessageBox(options)
      if (r.response !== 0) return null
    }
    const patch: Parameters<typeof editChartElement>[3] = {
      ...(op.kind ? { kind: engineChartKind(op.kind) } : {}),
      ...(isHorizontalBarKind(op.kind) ? { barDir: 'bar' as const } : {}),
      ...(op.categories ? { categories: op.categories } : {}),
      ...(op.series ? { series: op.series } : {}),
      ...(op.title !== undefined ? { title: op.title } : {}),
      ...(op.colorScheme
        ? {
            colorScheme:
              chartColorSchemes(session.opened).find((s) => s.key === op.colorScheme)?.colors ??
              CHART_COLOR_SCHEMES[op.colorScheme],
          }
        : {}),
      ...(op.legendPos ? { legendPos: op.legendPos } : {}),
      ...(op.dataLabels !== undefined ? { dataLabels: op.dataLabels } : {}),
      ...(op.gridlines !== undefined ? { gridlines: op.gridlines } : {}),
      ...(op.minorGridlines !== undefined ? { minorGridlines: op.minorGridlines } : {}),
      ...(op.catGridlines !== undefined ? { catGridlines: op.catGridlines } : {}),
      ...(op.catMinorGridlines !== undefined ? { catMinorGridlines: op.catMinorGridlines } : {}),
      ...(op.holeSizePct !== undefined ? { holeSizePct: op.holeSizePct } : {}),
      ...(op.dataLabelSpec ? { dataLabelSpec: op.dataLabelSpec } : {}),
      ...(op.valAxisTickOut !== undefined ? { valAxisTickOut: op.valAxisTickOut } : {}),
      ...(op.catAxisTickOut !== undefined ? { catAxisTickOut: op.catAxisTickOut } : {}),
      ...(op.catAxisHidden !== undefined ? { catAxisHidden: op.catAxisHidden } : {}),
      ...(op.catAxisLineHidden !== undefined ? { catAxisLineHidden: op.catAxisLineHidden } : {}),
      ...(op.dropLines !== undefined ? { dropLines: op.dropLines } : {}),
      ...(op.hiLowLines !== undefined ? { hiLowLines: op.hiLowLines } : {}),
      ...(op.dataTable !== undefined ? { dataTable: op.dataTable } : {}),
      ...(op.catAxisTitle !== undefined ? { catAxisTitle: op.catAxisTitle } : {}),
      ...(op.valAxisTitle !== undefined ? { valAxisTitle: op.valAxisTitle } : {}),
      ...(op.gapWidthPct !== undefined ? { gapWidthPct: op.gapWidthPct } : {}),
      ...(op.overlapPct !== undefined ? { overlapPct: op.overlapPct } : {}),
      ...(op.valAxisHidden !== undefined ? { valAxisHidden: op.valAxisHidden } : {}),
      ...(op.switchRowCol ? { switchRowCol: true } : {}),
      ...(op.pointColors ? { pointColors: op.pointColors } : {}),
      ...(op.seriesColors ? { seriesColors: op.seriesColors } : {}),
      ...(op.seriesShapes ? { seriesShapes: op.seriesShapes } : {}),
    }
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setChart',
          target: { slide: op.slideIndex, el: op.sourceId },
          ...(op.groupId ? { group: op.groupId } : {}),
          patch,
        },
      ],
    })
    if (!r) return null
    // The chart part XML is updated; reparse the whole page to refresh the model
    const rebuilt = rebuildSlideWithReparse(session, op.slideIndex)
    if (!rebuilt) return null
    const topAfter = session.opened.deck.slides[op.slideIndex]?.elements[elIdx]
    return {
      slide: rebuilt,
      sourceId: at(topAfter)?.id ?? null,
      ...(op.groupId && topAfter ? { groupId: topAfter.id } : {}),
    }
  })

  ipcMain.handle('slides:chart-color-schemes', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? chartColorSchemes(session.opened) : null
  })

  ipcMain.handle(
    'slides:get-chart-data',
    (e, slideIndex: number, sourceId: string, groupId?: string) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const slide = session.opened.deck.slides[slideIndex]
      if (!slide) return null
      return getChartElementData(slide, sourceId, session.opened, groupId)
    },
  )

  // Selection Pane: rename (its other edits are in objects-ipc.ts)
  ipcMain.handle(
    'slides:set-element-name',
    (e, op: { slideIndex: number; sourceId: string; name: string }) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const r = sessionTxn(session, {
        ops: [
          { op: 'renameElement', target: { slide: op.slideIndex, el: op.sourceId }, name: op.name },
        ],
      })
      return r ? rebuildSlide(session, op.slideIndex) : null
    },
  )

  ipcMain.handle('slides:reorder-element', (e, op: ReorderElementOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        { op: 'reorderElement', target: { slide: op.slideIndex, el: op.sourceId }, dir: op.dir },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle(
    'slides:change-shape',
    (e, op: { slideIndex: number; sourceId: string; prst: string; groupId?: string }) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const r = sessionTxn(session, {
        ops: [
          {
            op: 'setShapeGeometry',
            target: { slide: op.slideIndex, el: op.sourceId },
            prst: op.prst,
            ...(op.groupId ? { group: op.groupId } : {}),
          },
        ],
      })
      return r ? rebuildSlide(session, op.slideIndex) : null
    },
  )

  ipcMain.handle(
    'slides:set-shape-adjust',
    (
      e,
      op: {
        slideIndex: number
        sourceId: string
        adjust: Record<string, number>
        warp?: string
        groupId?: string
        preview?: boolean
      },
    ) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const payload = {
        ...(op.warp
          ? { op: 'setTextBodyProps', props: { warp: { prst: op.warp, adj: op.adjust } } }
          : { op: 'setShapeAdjust', adjust: op.adjust }),
        target: { slide: op.slideIndex, el: op.sourceId },
        ...(op.groupId ? { group: op.groupId } : {}),
      }
      // Validate before the preview bookkeeping (same contract as edit-transform):
      // a failed first preview must not set transformPreview or clear the redo stack.
      if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
      // Gesture undo semantics: one whole drag = one undo step. The first preview
      // pushes a pre-gesture snapshot; later previews and the final commit do not.
      let pushed = false
      if (op.preview) {
        if (!session.transformPreview) {
          pushHistory(session)
          session.transformPreview = true
          pushed = true
        }
      } else if (session.transformPreview) {
        session.transformPreview = false
      } else {
        pushHistory(session)
        pushed = true
      }
      const r = journaledTxn(session, 'edit', { ops: [payload] })
      if (!r.applied) {
        if (pushed) {
          session.undoStack.pop()
          if (op.preview) session.transformPreview = false
        }
        return null
      }
      return rebuildSlide(session, op.slideIndex)
    },
  )

  // Edit Points: same gesture-undo contract as set-shape-adjust (one drag = one undo step)
  ipcMain.handle('slides:set-shape-geometry', (e, op: SetShapeGeometryOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const scale = op.fitWidthPx / (session.opened.deck.size.cx / EMU_PER_PX_96)
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const payload = {
      op: 'setShapeCustomGeometry',
      target: { slide: op.slideIndex, el: op.sourceId },
      path: {
        w: toEmu(op.pathPx.w),
        h: toEmu(op.pathPx.h),
        cmds: op.pathPx.cmds.map((c) => ({ op: c.op, pts: c.pts.map(toEmu) })),
      },
      ...(op.groupId ? { group: op.groupId } : {}),
    }
    if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
    let pushed = false
    if (op.preview) {
      if (!session.transformPreview) {
        pushHistory(session)
        session.transformPreview = true
        pushed = true
      }
    } else if (session.transformPreview) {
      session.transformPreview = false
    } else {
      pushHistory(session)
      pushed = true
    }
    const r = journaledTxn(session, 'edit', { ops: [payload] })
    if (!r.applied) {
      if (pushed) {
        session.undoStack.pop()
        if (op.preview) session.transformPreview = false
      }
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  })

  ipcMain.handle('slides:set-text-anchor', (e, op: Parameters<SlidesApi['setTextAnchor']>[0]) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: textTargetOps({ ...op, sourceIds: op.sourceIds ?? [op.sourceId] }).map((at) => ({
        op: 'setTextAnchor',
        ...at,
        anchor: op.anchor,
      })),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle(
    'slides:set-text-body-props',
    (e, op: Parameters<SlidesApi['setTextBodyProps']>[0]) => {
      const session = sessions.get(e.sender.id)
      if (!session) return null
      const targets = op.targets ?? [{ sourceId: op.sourceId }]
      const at = {
        slideIndex: op.slideIndex,
        sourceIds: targets.filter((t) => !t.groupId).map((t) => t.sourceId),
        members: targets.filter((t): t is Required<ElementTarget> => !!t.groupId),
      }
      const r = sessionTxn(session, {
        ops: textTargetOps(at).map((o) => ({ op: 'setTextBodyProps', ...o, props: op.props })),
      })
      if (!r) return null
      // Autofit takes effect as soon as it is chosen, not at the next text edit; insets, wrapping,
      // columns and direction change the room text has, so they refit the box too
      return refitTargets(session, at)
    },
  )

  ipcMain.handle('slides:set-effects', (e, op: SetEffectsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const targets = op.targets ?? [{ sourceId: op.sourceId }]
    const r = sessionTxn(session, {
      // one member that takes no effects does not hold back the rest of the selection
      ...(targets.length > 1 ? { isolation: 'per_op' as const } : {}),
      ops: targets.map((t) => ({
        op: 'setEffects',
        target: { slide: op.slideIndex, el: t.sourceId },
        effects: op.effects,
        ...(t.groupId ? { group: t.groupId } : {}),
      })),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:set-text-effects', (e, op: SetTextEffectsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { shadow, glow, reflection, warp, camera, bevel, extrusion } = op.effects ?? {}
    const given = (patch: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    const font = given({ shadow, glow, reflection, outline: op.outline })
    const text3d = given({ camera, bevel, extrusion })
    const props = given({ warp, text3d: Object.keys(text3d).length ? text3d : undefined })
    const r = sessionTxn(session, {
      // one shape that takes no text does not hold back the rest of the selection
      ...(op.targets.length > 1 ? { isolation: 'per_op' as const } : {}),
      ops: op.targets.flatMap((t) => {
        const at = {
          target: { slide: op.slideIndex, el: t.sourceId },
          ...(t.groupId ? { group: t.groupId } : {}),
        }
        return [
          ...(Object.keys(font).length ? [{ op: 'setFont', ...at, font }] : []),
          ...(Object.keys(props).length ? [{ op: 'setTextBodyProps', ...at, props }] : []),
        ]
      }),
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // Our marker still present = the last copy came from this app -> use internal element paste
  // (on macOS custom formats don't appear in availableFormats, so check via readBuffer)
  const clipboardMarker = (format: string) => {
    try {
      return clipboard.readBuffer(format).length > 0
    } catch {
      return false
    }
  }

  const ownSlideCopy = () => !!slideClipboard && clipboardMarker('io.genoffice.slides.slide')
  const ownElementCopy = () =>
    !!elementClipboard && elementClipboardMarkerMatches(elementClipboard.token)

  ipcMain.handle('slides:clipboard-external', (_e, only?: 'image' | 'text' | 'html') => {
    if (!only && ownSlideCopy()) return { kind: 'slide' }
    if (!only && ownElementCopy()) return { kind: 'internal' }
    // a spreadsheet puts a picture of the cells beside them: what can be read comes first
    if (!only || only === 'html') {
      const html = clipboardHtml()
      if (html) return { kind: 'html', html }
      if (only) return { kind: 'none' }
    }
    if (only !== 'text') {
      const img = clipboard.readImage()
      if (!img.isEmpty())
        return { kind: 'image', base64: img.toPNG().toString('base64'), ext: 'png' }
    }
    if (only !== 'image') {
      const text = clipboard.readText()
      if (text.trim()) return { kind: 'text', text }
    }
    return { kind: 'none' }
  })

  ipcMain.handle('slides:clipboard-contents', (): ClipboardContents => ({
    source: ownSlideCopy() ? 'slide' : ownElementCopy() ? 'elements' : 'external',
    image: !clipboard.readImage().isEmpty(),
    text: clipboard.readText().trim().length > 0,
    html: !!clipboardHtml(),
  }))

  // Menu-enable probe: is there anything a paste would act on? (no image decode)
  ipcMain.handle('slides:clipboard-probe', () => {
    if (ownSlideCopy() || ownElementCopy()) return true
    if (clipboard.availableFormats().some((f) => f.startsWith('image/'))) return true
    return clipboard.readText().trim().length > 0
  })

  ipcMain.handle('slides:copy-elements', (e, op: CopyElementsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return 0
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return 0
    const items = op.sourceIds
      .map((id) => slide.elements.find((el) => el.id === id))
      .filter((el): el is NonNullable<typeof el> => !!el)
      .map((el) => copyElementData(session.opened, slide, el))
    if (items.length) {
      const token = isElementClipboardToken(op.clipboardToken) ? op.clipboardToken : randomUUID()
      const cascade = newPasteCascade(op.cut ? null : pageKey(e.sender.id, op.slideIndex))
      copy(() => (elementClipboard = { items, cascade, token, senderId: e.sender.id }))
      // Write our marker to the OS clipboard: an external copy overwrites it, so at paste time it tells whether internal or external is newer
      clipboard.writeBuffer(ELEMENT_CLIPBOARD_FORMAT, Buffer.from(token))
    }
    return items.length
  })

  ipcMain.handle('slides:copy-elements-image', (e, clipboardToken: string, pngBase64: string) => {
    if (!canWriteElementClipboardImage(elementClipboard, e.sender.id, clipboardToken)) return false
    return writeElementClipboardImage(clipboardToken, pngBase64)
  })

  ipcMain.handle('slides:paste-elements', (e, op: PasteElementsOp) => {
    const session = sessions.get(e.sender.id)
    const clip = elementClipboard
    if (!session || !clip?.items.length) return null
    if (!session.opened.deck.slides[op.slideIndex]) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    // Cascade only past occupied spots: the first paste onto another page lands
    // at the source coordinates exactly; the copy page and repeat
    // pastes keep shifting 16px per landing relative to the original.
    const target = pageKey(e.sender.id, op.slideIndex)
    const shiftPx = pasteShiftPx(clip.cascade, target)
    const shift = Math.round((shiftPx / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'pasteElements',
          target: { slide: op.slideIndex },
          items: clip.items,
          dx: shift,
          dy: shift,
        },
      ],
    })
    if (!r) return null
    recordPaste(clip.cascade, target)
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceIds: r.records![0]!.created! } : null
  })

  // Duplicate in place (⌘D / Option+drag copy): does not touch the app clipboard; the caller supplies the offset
  ipcMain.handle('slides:duplicate-elements', (e, op: DuplicateElementsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return null
    const items = op.sourceIds
      .map((id) => slide.elements.find((el) => el.id === id))
      .filter((el): el is NonNullable<typeof el> => !!el)
      .map((el) => copyElementData(session.opened, slide, el))
    if (!items.length) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'pasteElements',
          target: { slide: op.slideIndex },
          items,
          dx: toEmu(op.dxPx),
          dy: toEmu(op.dyPx),
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceIds: r.records![0]!.created! } : null
  })

  ipcMain.handle('slides:add-table', (e, op: AddTableOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    if (!session.opened.deck.slides[op.slideIndex]) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const rowH = op.rowHeightEmu && op.rowHeightEmu > 0 ? Math.round(op.rowHeightEmu) : null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addTable',
          target: { slide: op.slideIndex },
          rows: op.rows,
          cols: op.cols,
          offset: {
            x: toEmu(op.xPx),
            y: toEmu(op.yPx),
            cx: toEmu(op.wPx),
            cy: rowH ? rowH * op.rows : toEmu(op.hPx),
          },
          ...(rowH ? { rowHeightsEmu: Array.from({ length: op.rows }, () => rowH) } : {}),
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  // Freehand ink stroke commit: one transparent PNG picture element per stroke (cNvPr name has
  // the aislides-ink prefix, descr stores the vector points as JSON); undo/save/thumbnails all
  // go through the existing picture-element pipeline.
  ipcMain.handle('slides:add-ink', (e, op: AddInkOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addPicture',
          target: { slide: op.slideIndex },
          bytes: new Uint8Array(Buffer.from(op.base64, 'base64')),
          ext: 'png',
          offset: {
            x: toEmu(op.xPx),
            y: toEmu(op.yPx),
            cx: Math.max(1, toEmu(op.wPx)),
            cy: Math.max(1, toEmu(op.hPx)),
          },
          name: `aislides-ink ${Date.now().toString(36)}`,
          descr: op.payload,
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  // ── New insert capabilities: charts / SmartArt / icon bitmaps / audio-video / 3D / links / header-footer ──

  ipcMain.handle('slides:add-chart', (e, op: AddChartOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !session.opened.deck.slides[op.slideIndex]) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addChart',
          target: { slide: op.slideIndex },
          kind: engineChartKind(op.kind),
          ...(isHorizontalBarKind(op.kind) ? { barDir: 'bar' as const } : {}),
          ...(op.title ? { title: op.title } : {}),
          ...(op.gridlines ? { gridlines: true } : {}),
          ...(op.catGridlines ? { catGridlines: true } : {}),
          ...(op.holeSizePct !== undefined ? { holeSizePct: op.holeSizePct } : {}),
          ...(op.legendPos ? { legendPos: op.legendPos } : {}),
          ...(op.gapWidthPct !== undefined ? { gapWidthPct: op.gapWidthPct } : {}),
          ...(op.overlapPct !== undefined ? { overlapPct: op.overlapPct } : {}),
          ...(op.catAxisTickOut ? { catAxisTickOut: true } : {}),
          categories: op.categories,
          series: op.series,
          offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:add-smartart', (e, op: AddSmartArtOp) => {
    const session = sessions.get(e.sender.id)
    if (!session || !session.opened.deck.slides[op.slideIndex]) return null
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addSmartArt',
          target: { slide: op.slideIndex },
          layout: op.layout,
          // a layout with a real diagram behind it is written as one
          ...(realDiagramLayout(op.layout) ? { real: true } : {}),
          items: op.items,
          offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:add-image-bytes', (e, op: AddImageBytesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return null
    const deckSize = session.opened.deck.size
    const baseWidthPx = deckSize.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    const bytes = new Uint8Array(Buffer.from(op.base64, 'base64'))
    let offset: { x: number; y: number; cx: number; cy: number }
    if ('naturalPx' in op) {
      offset = pictureFrame(
        { width: deckSize.cx, height: deckSize.cy },
        op.naturalPx,
        imageDpiFromBytes(bytes),
        DEFAULT_PICTURE_DPI,
        {
          center: op.centerPx ? { x: toEmu(op.centerPx.x), y: toEmu(op.centerPx.y) } : undefined,
          minEmu: toEmu(24),
        },
      )
    } else {
      offset = {
        x: toEmu(op.xPx),
        y: toEmu(op.yPx),
        cx: Math.max(1, toEmu(op.wPx)),
        cy: Math.max(1, toEmu(op.hPx)),
      }
    }
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addPicture',
          target: { slide: op.slideIndex },
          bytes,
          ext: op.ext,
          offset,
          ...(op.name ? { name: op.name } : {}),
        },
      ],
    })
    if (!r) return { error: 'unsupported' as const, ext: op.ext }
    session.fitWidthPx = op.fitWidthPx
    const rebuilt = rebuildSlide(session, op.slideIndex)
    return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
  })

  ipcMain.handle('slides:replace-picture-bytes', (e, op: ReplacePictureBytesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide = session.opened.deck.slides[op.slideIndex]
    if (!slide) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'replacePicture',
          target: { slide: op.slideIndex, el: op.sourceId },
          bytes: new Uint8Array(Buffer.from(op.base64, 'base64')),
          ext: op.ext,
          ...(op.keepSrcRect ? { keepSrcRect: true } : {}),
        },
      ],
    })
    if (!r) return { error: 'unsupported' as const, ext: op.ext }
    return rebuildSlide(session, op.slideIndex)
  })

  // In-app playback caveats: AVI has no Chromium demuxer at all; mp4/m4v/mov
  // with e.g. AC-3/DTS audio plays silent.
  const mediaPlaybackWarning = (kind: 'video' | 'audio', ext: string, bytes: Uint8Array) => {
    if (kind !== 'video') return null
    if (ext === 'avi') return tm('mediaAviBody')
    if (ext === 'mp4' || ext === 'm4v' || ext === 'mov') {
      const codec = unplayableAudioCodec(bytes)
      if (codec) return tm('mediaNoAudioBody', { codec })
    }
    return null
  }

  // Video poster frame prefers the system thumbnail (QuickLook), falling back to a solid color on failure.
  const videoPoster = async (filePath: string) => {
    try {
      const thumb = await nativeImage.createThumbnailFromPath(filePath, { width: 960, height: 540 })
      if (!thumb.isEmpty()) return { bytes: new Uint8Array(thumb.toPNG()), ext: 'png' }
    } catch {
      /* Solid-color fallback */
    }
    return undefined
  }

  const embedMedia = async (
    session: Session,
    slideIndex: number,
    kind: 'video' | 'audio',
    bytes: Uint8Array,
    ext: string,
    name: string | undefined,
    opts: { filePath?: string; natural?: Size | null; center?: Point; fitWidthPx: number },
  ): Promise<AddMediaResult | null> => {
    const poster = kind === 'video' && opts.filePath ? await videoPoster(opts.filePath) : undefined
    const deckSize = session.opened.deck.size
    const slideSize = { width: deckSize.cx, height: deckSize.cy }
    const offset =
      kind === 'video'
        ? videoFrame(slideSize, opts.natural ?? videoSize(bytes, ext), opts.center)
        : audioFrame(slideSize, opts.center)
    const txn = sessionTxn(session, {
      ops: [
        {
          op: 'addMedia',
          target: { slide: slideIndex },
          kind,
          bytes,
          ext,
          ...(poster ? { poster } : {}),
          offset,
          ...(name ? { name } : {}),
        },
      ],
    })
    if (!txn) return null
    session.fitWidthPx = opts.fitWidthPx
    const rebuilt = rebuildSlide(session, slideIndex)
    if (!rebuilt) return null
    const warning = mediaPlaybackWarning(kind, ext, bytes)
    return {
      slide: rebuilt,
      sourceId: txn.records![0]!.created![0]!,
      ...(warning ? { warning } : {}),
    }
  }

  // Show a dialog to pick video/audio and embed it.
  ipcMain.handle(
    'slides:insert-media',
    async (e, slideIndex: number, kind: 'video' | 'audio', fitWidthPx: number) => {
      const session = sessions.get(e.sender.id)
      if (!session || !session.opened.deck.slides[slideIndex]) return null
      const parent = dialogParent()
      const filters =
        kind === 'video'
          ? [{ name: tm('filterVideo'), extensions: [...VIDEO_EXTS] }]
          : [{ name: tm('filterAudio'), extensions: [...AUDIO_EXTS] }]
      const options = {
        title: kind === 'video' ? tm('dlgInsertVideo') : tm('dlgInsertAudio'),
        properties: ['openFile' as const],
        filters,
      }
      const r = await showOpenDialogWithMemory(dialog, parent, options)
      if (r.canceled || !r.filePaths[0]) return null
      const filePath = r.filePaths[0]
      const bytes = new Uint8Array(await readFile(filePath))
      const ext = filePath.split('.').pop()!.toLowerCase()
      const fileName = baseName(filePath)

      // Warn up front, before the file lands on the slide
      const detail = mediaPlaybackWarning(kind, ext, bytes)
      if (detail) {
        const warn = {
          type: 'warning' as const,
          buttons: [tm('legacyPptOk')],
          message: tm('mediaUnsupportedTitle'),
          detail,
        }
        if (parent) await dialog.showMessageBox(parent, warn)
        else await dialog.showMessageBox(warn)
      }

      const result = await embedMedia(session, slideIndex, kind, bytes, ext, fileName, {
        filePath,
        fitWidthPx,
      })
      return result ? { slide: result.slide, sourceId: result.sourceId } : null
    },
  )

  // Media recorded by the renderer (screen-recording webm) or dropped on the canvas: placed like an inserted file
  ipcMain.handle('slides:add-media-bytes', async (event, op: AddMediaBytesOp) => {
    const session = sessions.get(event.sender.id)
    if (!session || !session.opened.deck.slides[op.slideIndex]) return null
    let bytes: Uint8Array
    try {
      if (
        'path' in op &&
        // canvas media drops are OS drops: the preload bridge records their
        // paths in the ledger, and the embed verifies against it
        !sharedPathGrants().has(event.sender.id, op.path)
      ) {
        return null
      }
      bytes =
        'path' in op
          ? new Uint8Array(await readFile(op.path))
          : new Uint8Array(Buffer.from(op.base64, 'base64'))
    } catch {
      return null
    }
    const deckSize = session.opened.deck.size
    const scale = op.fitWidthPx / (deckSize.cx / EMU_PER_PX_96)
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    return embedMedia(session, op.slideIndex, op.kind, bytes, op.ext, op.name, {
      filePath: 'path' in op ? op.path : undefined,
      natural: op.natural,
      center: op.centerPx ? { x: toEmu(op.centerPx.x), y: toEmu(op.centerPx.y) } : undefined,
      fitWidthPx: op.fitWidthPx,
    })
  })

  ipcMain.handle('slides:set-link', (e, op: SetLinkOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    // A javascript:/file: target must never be saved into the package.
    if (
      op.target?.kind === 'url' &&
      safeExternalUrl(op.target.url, { allowedProtocols: DECK_LINK_PROTOCOLS }) === null
    ) {
      return null
    }
    const r = sessionTxn(session, {
      ops: [{ op: 'setLink', target: { slide: op.slideIndex, el: op.sourceId }, link: op.target }],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  ipcMain.handle('slides:get-link', (e, slideIndex: number, sourceId: string) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    return getElementLink(session.opened, slideIndex, sourceId)
  })

  ipcMain.handle('slides:get-slide-links', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    if (!session) return []
    return getSlideLinks(session.opened, slideIndex).map(({ elementId, target }) => ({
      sourceId: elementId,
      target,
    }))
  })

  ipcMain.handle('slides:get-run-links', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    if (!session) return []
    return getRunLinks(session.opened, slideIndex).map(({ elementId, ...rest }) => ({
      sourceId: elementId,
      ...rest,
    }))
  })

  ipcMain.handle('slides:apply-header-footer', (e, op: HeaderFooterOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'applyHeaderFooter',
          settings: {
            footer: op.footer ?? null,
            slideNum: !!op.slideNum,
            date: op.date ?? null,
            ...(op.dateAuto ? { dateAuto: true } : {}),
          },
        },
      ],
    })
    if (!r) return null
    session.fitWidthPx = op.fitWidthPx
    return buildAllRenderSlides(session.opened, op.fitWidthPx)
  })

  ipcMain.handle('slides:get-header-footer', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    return slide ? readHeaderFooter(slide) : { footer: null, slideNum: false, date: null }
  })

  // Apply a theme (Design tab theme gallery): rewrite theme*.xml colors/fonts (scheme-referenced
  // colors follow), and remap the deck's explicit srgbClr wholesale to the new theme palette
  // (real-world decks have almost entirely explicit colors, so swapping only the theme changes
  // nothing visually). Element resolved colors come from the parse-time inheritance chain, so
  // after the surgery the deck reparses in memory; undo snapshots roll back as usual.
  ipcMain.handle('slides:apply-theme', (e, op: ApplyThemeOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const payload = {
      op: 'applyTheme',
      name: op.name,
      colors: op.colors,
      ...(op.majorFont ? { majorFont: op.majorFont } : {}),
      ...(op.minorFont ? { minorFont: op.minorFont } : {}),
    }
    // Plan first so an invalid request doesn't clear the redo stack
    const plan = runTxn(session.opened, { ops: [payload], dryRun: true })
    if (plan.failures?.length) return { error: plan.failures[0]!.error }
    pushHistory(session)
    const r = journaledTxn(session, 'edit', { ops: [payload] })
    if (!r.applied) {
      session.undoStack.pop()
      return { error: r.failures?.[0]?.error ?? 'applyTheme failed' }
    }
    const after = r.records![0]!.after as { patched: number }
    if (after.patched === 0) {
      // Nothing matched the spec; the op only baked pending edits — not an undo step
      session.undoStack.pop()
      return null
    }
    // Reparse so every element's resolved colors/fonts refresh. In-memory
    // (reparseDeck) instead of savePptx -> openPptx: the zip roundtrip's
    // contiguous buffer fails on large decks
    session.opened = reparseDeck(session.opened)
    // Reopening cleared element-level dirty; the session-level flag preserves the "unsaved" state (reset on save)
    markMetaDirty(session)
    session.fitWidthPx = op.fitWidthPx
    return buildAllRenderSlides(session.opened, op.fitWidthPx)
  })

  ipcMain.handle('slides:list-replaceable-fonts', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return []
    return listReplaceableFonts(session.opened, session.opened.deck.slides.map(patchSlideXml))
  })

  // Entry surgery like apply-theme: the deck reparses in memory so resolved fonts refresh
  ipcMain.handle('slides:replace-font', (e, op: ReplaceFontOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const payload = { op: 'replaceFont', from: op.from, to: op.to }
    const plan = runTxn(session.opened, { ops: [payload], dryRun: true })
    if (plan.failures?.length) return { error: plan.failures[0]!.error }
    pushHistory(session)
    const r = journaledTxn(session, 'edit', { ops: [payload] })
    if (!r.applied) {
      session.undoStack.pop()
      return { error: r.failures?.[0]?.error ?? 'replaceFont failed' }
    }
    session.opened = reparseDeck(session.opened)
    markMetaDirty(session)
    session.fitWidthPx = op.fitWidthPx
    return buildAllRenderSlides(session.opened, op.fitWidthPx)
  })

  ipcMain.handle('slides:set-transition', (e, op: SetTransitionOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const slides = session.opened.deck.slides
    const idxs =
      op.slideIndex === -1 ? slides.map((_, i) => i) : slides[op.slideIndex] ? [op.slideIndex] : []
    if (idxs.length === 0) return false
    const r = sessionTxn(session, {
      ops: idxs.map((i) => ({
        op: 'setTransition',
        target: { slide: i },
        kind: op.kind,
        ...(op.variant ? { variant: op.variant } : {}),
      })),
    })
    return r !== null
  })

  // left out for a slide without one
  const transitionSound = (slide: Slide): { sound?: TransitionSound } => {
    const sound = readSlideTransitionSoundXml(slide.bodySuffix)
    if (sound.kind === 'none') return {}
    return {
      sound:
        sound.kind === 'file'
          ? { kind: 'file', name: sound.name, loop: sound.loop }
          : { kind: 'stop' },
    }
  }

  ipcMain.handle('slides:get-transition-info', (e, slideIndex: number): TransitionInfo => {
    const slide = sessions.get(e.sender.id)?.opened.deck.slides[slideIndex]
    return slide
      ? {
          kind: getSlideTransition(slide),
          ...getSlideTransitionOptions(slide),
          advanceMs: getSlideAdvanceTime(slide),
          ...transitionSound(slide),
        }
      : { kind: 'none', variant: null, durationMs: null, advanceOnClick: true, advanceMs: null }
  })

  ipcMain.handle('slides:get-show-timings', (e): ShowTiming[] =>
    (sessions.get(e.sender.id)?.opened.deck.slides ?? []).map((slide) => {
      const { advanceOnClick, ...options } = getSlideTransitionOptions(slide)
      const called = mediaCallSpids(slide)
      const narration = new Set(narrationSpids(slide))
      const targets = called.length ? animTargets(slide) : null
      const hidden = hiddenMediaIds(slide)
      return {
        advanceMs: getSlideAdvanceTime(slide),
        advanceOnClick,
        transition: { kind: getSlideTransition(slide), ...options },
        ...transitionSound(slide),
        ...(targets
          ? { mediaCallIds: called.flatMap((spid) => targets.get(spid)?.el.id ?? []) }
          : {}),
        ...(hidden.length ? { hiddenMediaIds: hidden } : {}),
        ...(narration.size
          ? {
              narrationIds: slide.elements
                .filter((el) => narration.has(elementSpid(el) ?? -1))
                .map((el) => el.id),
            }
          : {}),
      }
    }),
  )

  ipcMain.handle('slides:set-transition-options', (e, op: SetTransitionOptionsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session?.opened.deck.slides[op.slideIndex]) return false
    const target = { slide: op.slideIndex }
    const { variant, durationMs, advanceOnClick, advanceMs } = op
    const r = sessionTxn(session, {
      ops: [
        ...(variant !== undefined || durationMs !== undefined || advanceOnClick !== undefined
          ? [{ op: 'setTransitionOptions', target, variant, durationMs, advanceOnClick }]
          : []),
        ...(advanceMs !== undefined ? [{ op: 'setAdvanceTime', target, ms: advanceMs }] : []),
      ],
    })
    return r !== null
  })

  ipcMain.handle('slides:apply-transition-to-all', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    const slides = session?.opened.deck.slides
    // no other slide to give it to: nothing is written, and the caller is told so
    if (!session || !slides?.[slideIndex] || slides.length < 2) return false
    // copied as the file has it, so a direction the model does not list stays what it is
    const r = sessionTxn(session, {
      ops: slides.flatMap((_, i) =>
        i === slideIndex ? [] : [{ op: 'copyTransition', target: { slide: i }, from: slideIndex }],
      ),
    })
    return r !== null
  })

  ipcMain.handle('slides:set-transition-sound', (e, op: SetTransitionSoundOp) => {
    const session = sessions.get(e.sender.id)
    if (!session?.opened.deck.slides[op.slideIndex]) return false
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTransitionSound',
          target: { slide: op.slideIndex },
          ...(op.sound !== undefined ? { sound: op.sound } : { loop: op.loop }),
        },
      ],
    })
    return r !== null
  })

  ipcMain.handle('slides:pick-sound-file', async (_e, title: string) => {
    const r = await showOpenDialogWithMemory(dialog, dialogParent(), {
      title,
      properties: ['openFile' as const],
      filters: [{ name: 'WAV', extensions: ['wav'] }],
    })
    if (r.canceled || !r.filePaths[0]) return null
    const bytes = await readFile(r.filePaths[0])
    return { name: basename(r.filePaths[0]), wavBase64: bytes.toString('base64') }
  })

  const soundUrl = (bytes: Uint8Array, ext: string): string =>
    `data:${AV_MIME[ext] ?? 'audio/wav'};base64,${Buffer.from(bytes).toString('base64')}`

  ipcMain.handle('slides:get-transition-sound-url', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    const bytes = session && readSlideTransitionSoundBytes(session.opened, slideIndex)
    return bytes ? soundUrl(bytes, 'wav') : null
  })

  ipcMain.handle('slides:get-effect-sound-url', (e, slideIndex: number, rId: string) => {
    const session = sessions.get(e.sender.id)
    const sound = session && readSlideSoundBytes(session.opened, slideIndex, rId)
    return sound ? soundUrl(sound.bytes, sound.ext) : null
  })

  // Rehearsal timing save: batch-write each page's auto-advance time (<p:transition advTm>, ms)
  ipcMain.handle('slides:set-advance-times', (e, op: SetAdvanceTimesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const slides = session.opened.deck.slides
    const targets = op.times.filter((t) => slides[t.slideIndex])
    if (targets.length === 0) return false
    const r = sessionTxn(session, {
      ops: targets.map((t) => ({
        op: 'setAdvanceTime',
        target: { slide: t.slideIndex },
        ms: t.ms,
      })),
    })
    return r !== null
  })

  // ── Shape animations (<p:timing>; the spid <-> temporary element id mapping happens here) ──
  const playItems = (session: Session, slide: Slide, slideIndex: number): AnimationItem[] => {
    const typeLabel: Record<string, string> = {
      text: tm('labelTextBox'),
      shape: tm('labelShape'),
      picture: tm('labelPicture'),
      group: tm('labelGroup'),
      table: tm('labelTable'),
      chart: tm('labelChart'),
      passthrough: tm('labelObject'),
    }
    return animationItems(
      slide,
      (el) => el?.name || typeLabel[el?.type ?? ''] || tm('labelObject'),
      {
        colors: readThemeScheme(session.opened)?.colors,
        render: (alone) =>
          buildRenderSlide(alone, session.opened.deck.size, {
            fitWidthPx: session.fitWidthPx,
            media: makeMediaResolver(session.opened, slide.path),
            metrics: getFontMetrics(session.opened),
            slideNo: slideIndex + 1,
          }),
      },
    )
  }

  ipcMain.handle('slides:get-animations', (e, slideIndex: number): AnimationItem[] => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    return session && slide ? playItems(session, slide, slideIndex) : []
  })

  ipcMain.handle('slides:preview-animations', (e, op: SetAnimationsOp): AnimationItem[] => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[op.slideIndex]
    if (!session || !slide) return []
    // written into a slide of its own, which is then forgotten
    const trial = { ...slide }
    setSlideAnimations(trial, animationsOf(slide, op.items).anims)
    return playItems(session, trial, op.slideIndex)
  })

  // Pairing keys for Morph transitions: sourceId changes on every reparse, so match across pages by cNvPr id/name
  ipcMain.handle('slides:get-shape-keys', (e, slideIndex: number): ShapeKey[] => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    if (!slide) return []
    return slide.elements.map((el) => {
      // Hidden elements parse as passthroughs without a model name: read their own cNvPr
      const cNvPr = /<p:cNvPr\b[^>]*>/.exec(el.anchor?.originalXml ?? '')?.[0] ?? ''
      const rawName = /\sname="([^"]*)"/.exec(cNvPr)?.[1]
      return {
        sourceId: el.id,
        spid: elementSpid(el),
        name: el.name ?? (rawName ? decodeXmlAttr(rawName) : ''),
        ...(/\shidden="(?:1|true)"/.test(cNvPr) ? { hidden: true } : {}),
      }
    })
  })

  ipcMain.handle('slides:set-animations', (e, op: SetAnimationsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const r = sessionTxn(session, {
      ops: [{ op: 'setAnimations', target: { slide: op.slideIndex }, items: op.items }],
    })
    return r !== null
  })

  ipcMain.handle('slides:set-hidden', (e, op: SetSlideHiddenOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [{ op: 'setHidden', target: { slide: op.slideIndex }, hidden: op.hidden }],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  })

  // ── Section management: presentation.xml surgery, riding on snapshot undo and savePptx ──
  ipcMain.handle('slides:get-sections', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? getSections(session.opened) : []
  })

  // Section shims share one shape: single op, metaDirty, echo the op's section payload back.
  const sectionShim = (e: Electron.IpcMainInvokeEvent, op: Record<string, unknown>) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, { ops: [op as Parameters<typeof runTxn>[1]['ops'][0]] })
    if (!r) return null
    markMetaDirty(session)
    return r.records![0]!.after
  }

  ipcMain.handle('slides:set-sections', (e, sections: SectionInfo[]) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    if (!sectionShim(e, { op: 'setSections', sections })) return null
    return getSections(session.opened)
  })

  ipcMain.handle('slides:add-section', (e, op: AddSectionOp) =>
    sectionShim(e, { op: 'addSection', atSlideIndex: op.atSlideIndex, name: op.name }),
  )

  ipcMain.handle('slides:rename-section', (e, op: RenameSectionOp) =>
    sectionShim(e, { op: 'renameSection', id: op.id, name: op.name }),
  )

  ipcMain.handle('slides:remove-section', (e, op: RemoveSectionOp) =>
    sectionShim(e, { op: 'removeSection', id: op.id }),
  )

  // Section header + its slides in one undo step. Slides go highest index first so the
  // numeric targets stay valid as the deck shrinks; the deck keeps at least one slide.
  ipcMain.handle('slides:remove-section-slides', (e, op: RemoveSectionSlidesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const total = session.opened.deck.slides.length
    const { lead, sections } = normalizeSections(getSections(session.opened), total)
    const indices = op.id == null ? lead : sections.find((s) => s.id === op.id)?.slideIndices
    if (!indices || indices.length >= total) return null
    const ops: Parameters<typeof runTxn>[1]['ops'] = [...indices]
      .reverse()
      .map((i) => ({ op: 'deleteSlide', target: { slide: i } }))
    if (op.id != null) ops.push({ op: 'removeSection', id: op.id })
    if (!ops.length) return null
    const r = sessionTxn(session, { ops })
    if (!r) return null
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      sections: getSections(session.opened),
    }
  })

  // Drag to reorder slides (sldIdLst + deck.slides + section membership)
  ipcMain.handle('slides:move-slide', (e, op: MoveSlideOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const r = sessionTxn(session, {
      ops: [{ op: 'moveSlide', target: { slide: op.fromIndex }, to: op.toIndex }],
    })
    if (!r) return null
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      sections: getSections(session.opened),
    }
  })

  ipcMain.handle('slides:move-slides', (e, op: MoveSlidesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const steps = planSlideMoves(session.opened.deck.slides.length, op.slideIndexes, op.insertAt)
    if (!steps.length) return null
    const r = sessionTxn(session, {
      ops: steps.map((st) => ({ op: 'moveSlide' as const, target: { slide: st.from }, to: st.to })),
    })
    if (!r) return null
    markMetaDirty(session)
    return {
      ...buildSlideUpdate(session, before),
      sections: getSections(session.opened),
    }
  })

  // Moving a whole section changes slide order (sldIdLst + deck.slides)
  ipcMain.handle('slides:move-section', (e, op: MoveSectionOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = session.opened.deck.slides.map((s) => s.path)
    const sections = sectionShim(e, { op: 'moveSection', id: op.id, dir: op.dir })
    if (!sections) return null
    return {
      ...buildSlideUpdate(session, before),
      sections,
    }
  })

  // ── Speaker notes / comments (archive surgery, riding on snapshot undo and savePptx) ────
  ipcMain.handle('slides:get-notes', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[slideIndex]
    return session && slide ? getSlideNotes(session.opened.archive, slide.path) : ''
  })

  ipcMain.handle('slides:set-notes', (e, op: SetNotesOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    const r = sessionTxn(session, {
      ops: [{ op: 'setNotes', target: { slide: op.slideIndex }, text: op.text }],
    })
    if (r) markMetaDirty(session)
    return r !== null
  })

  ipcMain.handle('slides:get-comments', (e, slideIndex: number) => {
    const session = sessions.get(e.sender.id)
    return session ? paneComments(session, slideIndex) : []
  })

  // Read-only snapshot of every page's comments in deck order (one array per slide,
  // empty included). The all-pages view and its empty state use it; no part is written.
  ipcMain.handle('slides:get-all-comments', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return []
    return session.opened.deck.slides.map((_slide, i) => paneComments(session, i))
  })

  ipcMain.handle('slides:add-comment', (e, op: AddCommentOp) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[op.slideIndex]
    if (!session || !slide) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'addComment',
          target: { slide: op.slideIndex },
          author: commentAuthorName(),
          text: op.text,
          ...(op.parent ? { parent: op.parent } : {}),
        },
      ],
    })
    if (!r) return null
    markMetaDirty(session)
    return paneComments(session, op.slideIndex)
  })

  ipcMain.handle('slides:delete-comment', (e, op: DeleteCommentOp) => {
    const session = sessions.get(e.sender.id)
    const slide = session?.opened.deck.slides[op.slideIndex]
    if (!session || !slide) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'deleteComment',
          target: { slide: op.slideIndex },
          authorId: op.authorId,
          idx: op.idx,
        },
      ],
    })
    if (!r) return null
    markMetaDirty(session)
    return paneComments(session, op.slideIndex)
  })

  ipcMain.handle('slides:resolve-comment', (e, op: ResolveCommentOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const { slideIndex, authorId, idx, resolved } = op
    const r = sessionTxn(session, {
      ops: [{ op: 'resolveComment', target: { slide: slideIndex }, authorId, idx, resolved }],
    })
    if (!r) return null
    markMetaDirty(session)
    return paneComments(session, slideIndex)
  })

  // System clipboard while text-editing (menu commands are echoed back by the renderer per context)
  ipcMain.handle('slides:native-clipboard', (e, op: NativeClipboardOp) => {
    if (op === 'cut') e.sender.cut()
    else if (op === 'copy') e.sender.copy()
    else if (op === 'pasteAndMatchStyle') e.sender.pasteAndMatchStyle()
    else e.sender.paste()
  })

  ipcMain.handle('slides:history-batch-begin', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return false
    beginHistoryBatch(session)
    return true
  })

  ipcMain.handle('slides:history-batch-end', (e) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const before = endHistoryBatch(session)
    return before ? registerAiSnapshot(session, before) : null
  })

  ipcMain.handle('slides:ai-snapshot-restore', (e, id: number) => {
    const session = sessions.get(e.sender.id)
    if (!session || session.masterEdit || session.historyBatch) return null
    if (!restoreAiSnapshot(session, id)) return null
    scheduleDeckBroadcast(session)
    return buildAllRenderSlides(session.opened, session.fitWidthPx)
  })

  ipcMain.handle('slides:timeline-restore-bytes', async (e, raw: unknown) => {
    const session = sessions.get(e.sender.id)
    if (!session || session.masterEdit || session.historyBatch) return null
    const bytes =
      raw instanceof Uint8Array
        ? raw
        : ArrayBuffer.isView(raw)
          ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
          : null
    if (!bytes || bytes.byteLength === 0) return null
    try {
      const opened = await openPptx(bytes)
      settleStaleHistoryBatch(session)
      session.undoStack.push(takeSnapshot(session))
      session.redoStack.length = 0
      restoreSnapshot(session, {
        slides: opened.deck.slides,
        entries: new Map(opened.archive.entries.parts()),
        size: { ...opened.deck.size },
        metaDirty: true,
        savedAs: null,
      })
      scheduleHistoryNotify(session)
      scheduleDeckBroadcast(session)
      return buildAllRenderSlides(session.opened, session.fitWidthPx)
    } catch {
      return null
    }
  })

  // Which AI rollback points are still in the ring: the panel tells a point
  // pushed out by newer runs from one that only cannot be used right now
  ipcMain.handle('slides:ai-snapshot-alive', (e, ids: unknown) => {
    const session = sessions.get(e.sender.id)
    if (!session || !Array.isArray(ids)) return []
    return ids.filter(
      (id): id is number => typeof id === 'number' && session.aiSnapshots?.has(id) === true,
    )
  })

  for (const [channel, by] of [
    ['slides:undo', -1],
    ['slides:redo', 1],
  ] as const)
    ipcMain.handle(channel, (e) => {
      const session = sessions.get(e.sender.id)
      // the master views have an undo of their own (slides:master-step)
      if (!session || session.masterEdit || !stepHistory(session, by)) return null
      return buildAllRenderSlides(session.opened, session.fitWidthPx)
    })

  ipcMain.on('slides:note-view', (e, view: DeckView) => {
    const session = sessions.get(e.sender.id)
    if (session) session.view = view
  })
  ipcMain.handle('slides:history-view', (e) => sessions.get(e.sender.id)?.view ?? null)

  ipcMain.handle('slides:is-dirty', (e, contentOnly?: unknown) => {
    const session = sessions.get(e.sender.id)
    return contentOnly === true ? !!session && sessionDirty(session) : slidesIsDirty(e.sender.id)
  })

  ipcMain.handle('slides:password-status', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? openPasswordOf(session).status : null
  })

  ipcMain.handle('slides:request-password', (e, value: unknown) => {
    const session = sessions.get(e.sender.id)
    if (!session || session.masterEdit) return null
    if (value !== null && (typeof value !== 'string' || value.length === 0 || value.length > 1024))
      return null
    return openPasswordOf(session).request(value)
  })

  ipcMain.handle('slides:save', async (e, auto?: unknown) => {
    const session = sessions.get(e.sender.id)
    if (!session) return { ok: false, error: 'no file open' }
    const previousPath = session.path
    let target = previousPath
    // An untitled deck asks where its first save goes (decision 0061: nothing
    // lands in the user's folders unasked — template copies, AI-generated decks
    // and new blank decks alike); the AutoSave pass leaves it alone until then
    if (!session.path) {
      if (auto === true) return { ok: false, reason: 'external-modified' }
      const firstName = session.firstSaveName || `${tm('untitledDeck')}.pptx`
      // a deck whose panel has a project is offered in that folder (spec 6)
      const projectDir = await runtime.newDocumentDir?.(e.sender.id)
      const picked = await showSaveDialogWithMemory(
        dialog,
        dialogParent(),
        {
          defaultPath:
            projectDir && !isAbsolute(firstName) ? join(projectDir, firstName) : firstName,
          filters: [{ name: 'PowerPoint', extensions: ['pptx'] }],
        },
        getDraftsDir(),
      )
      // nothing written: the deck stays unsaved and no failure is shown
      if (picked.canceled || !picked.filePath) return { ok: false, reason: 'external-modified' }
      target = /\.pptx$/i.test(picked.filePath) ? picked.filePath : picked.filePath + '.pptx'
    }
    // Split-view copy pair (same deck open in another pane): when the disk
    // moved past what this copy read, a save the user asked for asks before
    // overwriting — cancelling keeps the disk copy (the deck stays dirty
    // below) — while the AutoSave timer's own pass (auto, the only automatic
    // save source) defers silently. The flag is the caller's, not the
    // AutoSave toggle: a manual save with the toggle on still asks.
    // A path open nowhere else skips the guard entirely.
    if (auto === true) {
      if (await shouldDeferAutoSave(session.path, session.diskState)) {
        return { ok: false, reason: 'external-modified' }
      }
    } else if (
      isPathOpenElsewhere(session.path) &&
      (await isModifiedSince(session.diskState, session.path))
    ) {
      const verdict = await confirmOverwriteIfConflicted({
        parent: dialogParent() ?? null,
        path: session.path,
        recorded: session.diskState,
        lang: getUiLang(),
      })
      if (verdict === 'cancel') return { ok: false, reason: 'external-modified' }
    }
    try {
      const metaRevAtSave = session.metaRev ?? 0
      if (sessions.get(e.sender.id) !== session || session.path !== previousPath) {
        return { ok: false, reason: 'external-modified' }
      }
      await writeDeckFile(session, target, auto !== true)
      if (!previousPath) {
        session.path = target
        session.askPathOnFirstSave = false
        followTemplateSelection(session, '', target)
        await pushRecent(target)
        slidesOpenedHook?.(e.sender, target, 'saved')
      }
      // the saved bytes are the new baseline for the split-view guard
      session.diskState = (await deckDiskState(session.path)) ?? undefined
      recoveryCopiesSaved(session, previousPath)
      // Bake the saved patches back into the in-memory model (clears dirty, syncs
      // anchor.originalXml with disk) — a full reopen would re-read and unzip the
      // whole package, doubling save latency on large decks. Element ids survive,
      // but the renderer still expects the render tree in the response.
      commitSaved(session.opened)
      markSaved(session, metaRevAtSave)
      noteDocumentWritten({ path: session.path, webContentsId: e.sender.id, auto: auto === true })
      return {
        ok: true,
        path: session.path,
        dirty: slidesIsDirty(e.sender.id),
        slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
      }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  // Project folders (spec 6): the run a create flow handed to this untitled deck
  // ended well. The deck's bytes go to the shell's project writer, which picks
  // the folder from the panel's project and a free name (never over a file);
  // the renderer names neither. The deck then becomes that file like a first
  // save. Without a project (or a shell) nothing is written: `skipped`.
  ipcMain.handle('slides:save-into-project', async (e) => {
    const session = sessions.get(e.sender.id)
    const write = runtime.writeNewDocument
    if (!session || session.path || session.masterEdit || !write) {
      return { ok: false, skipped: true }
    }
    const fileName = projectDeckFileName(session.firstSaveName)
    try {
      const metaRevAtSave = session.metaRev ?? 0
      const written = await write(
        e.sender.id,
        fileName,
        deckFileBytes(
          await savePptx(session.opened),
          session.openPassword?.snapshot(false).password ?? null,
        ),
      )
      // no project chosen, or a save that asked where landed meanwhile
      if (!written || session.path) return { ok: false, skipped: true }
      session.path = written
      session.askPathOnFirstSave = false
      followTemplateSelection(session, '', written)
      await pushRecent(written)
      slidesOpenedHook?.(e.sender, written, 'saved')
      session.diskState = (await deckDiskState(written)) ?? undefined
      recoveryCopiesSaved(session, '')
      commitSaved(session.opened)
      markSaved(session, metaRevAtSave)
      noteDocumentWritten({ path: session.path, webContentsId: e.sender.id, auto: false })
      return {
        ok: true,
        path: written,
        dirty: slidesIsDirty(e.sender.id),
        slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('slides:save-as', async (e, defaultName: string) => {
    const session = sessions.get(e.sender.id)
    if (!session) return { ok: false, error: 'no file open' }
    const parent = dialogParent()
    const options = {
      // with copy formats on offer the suggestion carries no extension: the
      // file type chosen in the dialog supplies it
      defaultPath: slidesSaveAsSuggestion(saveAsSuggestion(session.path, defaultName)),
      // the deck's own type first, then the copies (PDF, one PNG per slide)
      filters: slidesSaveAsFilters((key) => tm(key)),
    }
    const r = await showSaveDialogWithMemory(dialog, parent, options, getDraftsDir())
    if (r.canceled || !r.filePath) return { ok: false }
    const pick = resolveSlidesSaveAsPick(r.filePath)
    if (pick.kind !== 'pptx' && session.openPassword?.status.pending) return { ok: false }
    // A copy format writes no deck: the renderer runs the existing export to
    // the picked path, and the session keeps its path, dirty state and
    // recovery copy. The PNG name is authorized for one image export.
    if (pick.kind === 'pdf') return { ok: false, exportAs: 'pdf', path: pick.path }
    if (pick.kind === 'png') {
      saveAsImageTargets.authorize(e.sender.id, pick.path)
      return { ok: false, exportAs: 'png', path: pick.path }
    }
    const target = pick.path
    try {
      const metaRevAtSave = session.metaRev ?? 0
      const previousPath = session.path
      if (sessions.get(e.sender.id) !== session) return { ok: false }
      await writeDeckFile(session, target, true)
      followTemplateSelection(session, session.path, target)
      session.path = target
      session.diskState = (await deckDiskState(target)) ?? undefined
      await pushRecent(target)
      syncAttachedPaths(session, target)
      commitSaved(session.opened)
      markSaved(session, metaRevAtSave)
      // after the deck reads as saved: a copy a pass wrote while the steps
      // above awaited (the deck still looked unsaved) is removed too
      recoveryCopiesSaved(session, previousPath)
      noteDocumentWritten({ path: session.path, webContentsId: e.sender.id, auto: false })
      return {
        ok: true,
        path: target,
        dirty: slidesIsDirty(e.sender.id),
        slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
      }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  // ── Export (PDF / images): the renderer renders hi-res PNGs with offscreen Konva; the main process handles dialogs/writing ──

  ipcMain.handle('slides:pick-export-dir', async () => {
    const parent = dialogParent()
    const options = {
      title: tm('dlgPickExportDir'),
      buttonLabel: tm('btnExport'),
      properties: ['openDirectory' as const, 'createDirectory' as const],
    }
    const r = await showOpenDialogWithMemory(dialog, parent, options)
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })

  ipcMain.handle(
    'slides:export-images',
    async (e, op: ExportImagesOp): Promise<ExportImagesResult> => {
      try {
        const ext = op.format === 'jpg' ? 'jpg' : 'png'
        if (op.saveAsTarget !== undefined && ext !== 'png') {
          return { ok: false, error: 'Save As images are PNG' }
        }
        // Save As › PNG: the one name the person typed becomes one file per
        // slide beside it, and only a name this tab's Save As dialog returned
        const paths =
          op.saveAsTarget !== undefined
            ? saveAsImageTargets.take(e.sender.id, op.saveAsTarget, op.pngsBase64.length)
            : buildExportImagePaths(op.dir, op.baseName, op.pngsBase64.length, ext)
        if (!paths) return { ok: false, error: 'export target was not authorized' }
        for (let i = 0; i < paths.length; i++) {
          await writeFile(paths[i], Buffer.from(op.pngsBase64[i], 'base64'))
          noteDocumentMade({ path: paths[i], webContentsId: e.sender.id })
        }
        return { ok: true, paths }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  ipcMain.handle('slides:pick-export-pdf-path', async (_e, defaultName: string) => {
    const parent = dialogParent()
    const options = {
      title: tm('dlgExportPdf'),
      defaultPath: defaultName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    }
    const r = await showSaveDialogWithMemory(dialog, parent, options, getDraftsDir())
    return r.canceled || !r.filePath ? null : r.filePath
  })

  ipcMain.handle(
    'slides:save-picture',
    async (_e, op: SavePictureOp): Promise<SavePictureResult> => {
      const options = {
        title: tm('dlgSavePicture'),
        defaultPath: `${op.defaultName}.png`,
        filters: [{ name: 'PNG', extensions: ['png'] }],
      }
      const r = await showSaveDialogWithMemory(dialog, dialogParent(), options, getDraftsDir())
      if (r.canceled || !r.filePath) return { ok: false }
      try {
        await writeFile(r.filePath, Buffer.from(op.pngBase64, 'base64'))
        return { ok: true, path: r.filePath }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  ipcMain.handle('slides:export-pdf', async (e, op: ExportPdfOp): Promise<ExportPdfResult> => {
    return exportSlidesPdf({
      ...op,
      // hidden window: without this, throttled timers/rAF stall the
      // PRINT_READY_SCRIPT settle wait (same as the headless export window)
      createWindow: () =>
        new BrowserWindow({
          show: false,
          webPreferences: { sandbox: true, backgroundThrottling: false },
        }),
      openExportedPdf: (path) => {
        noteDocumentMade({ path, webContentsId: e.sender.id })
        openExportedPdf(path)
      },
    })
  })

  /** Hidden window the system print dialog prints from (Windows shows it for the dialog). */
  const createPrintDialogWindow = (sender: WebContents | undefined): BrowserWindow => {
    const owner = (sender ? hostWindowFor(sender) : undefined) ?? dialogParent()
    return new BrowserWindow({
      show: false,
      ...(owner && !owner.isDestroyed() ? { parent: owner } : {}),
      ...(process.platform === 'win32'
        ? {
            width: 900,
            height: 700,
            autoHideMenuBar: true,
            closable: false,
            skipTaskbar: true,
          }
        : {}),
      webPreferences: { sandbox: true },
    })
  }

  ipcMain.handle(
    'slides:print',
    async (e, op: PrintSlidesOp): Promise<{ ok: boolean; error?: string }> => {
      // Page assembly is shared with the renderer's print-preview pane (print-html.ts)
      const html = slidesPrintHtml(op)
      return printSlidesHtml(html, createPrintDialogWindow(e.sender))
    },
  )

  // Advanced print (decision 0141): the job PDF is the same print document
  // printed to PDF; arranging, rasterizing and sending are shared.
  ensurePrintLayoutIpc({
    ipcMain,
    labelSpecPath: () => join(app.getPath('userData'), LABEL_SPEC_FILE_NAME),
  })
  registerPrintLayoutIpc<PrintSlidesOp>('slides', {
    ipcMain,
    buildJobPdf: (_e, op) =>
      slidesPrintJobPdf(
        op,
        () =>
          // hidden: without backgroundThrottling off the readiness wait can stall
          new BrowserWindow({
            show: false,
            webPreferences: { sandbox: true, backgroundThrottling: false },
          }),
      ),
    createPrintWindow: (e) => createPrintDialogWindow(webContents.fromId(e.sender.id)),
    pickSavePath: async (e) => {
      const session = sessions.get(e.sender.id)
      const name = session?.path
        ? basename(session.path).replace(/\.pptx$/i, '')
        : session
          ? untitledRecoveryTitle(session)
          : tm('untitledDeck')
      const r = await showSaveDialogWithMemory(
        dialog,
        dialogParent(),
        {
          title: tm('dlgExportPdf'),
          defaultPath: `${name}.pdf`,
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        },
        getDraftsDir(),
      )
      return r.canceled || !r.filePath ? null : r.filePath
    },
    pickImageSavePath: async (e, _editor, image) => {
      const session = sessions.get(e.sender.id)
      const name = session?.path
        ? basename(session.path).replace(/\.pptx$/i, '')
        : session
          ? untitledRecoveryTitle(session)
          : tm('untitledDeck')
      const spec = imageSaveDialogSpec(name, image)
      const r = await showSaveDialogWithMemory(
        dialog,
        dialogParent(),
        {
          defaultPath: spec.defaultFileName,
          filters: spec.filters,
        },
        getDraftsDir(),
      )
      return r.canceled || !r.filePath ? null : r.filePath
    },
  })

  ipcMain.handle('slides:recent', () => readRecent())

  // ---- headless export mode (--headless-export) ----

  ipcMain.handle('slides:consume-headless-export', (e): string | null => {
    const target = headlessExportTargets.get(e.sender.id) ?? null
    headlessExportTargets.delete(e.sender.id)
    return target
  })

  ipcMain.on('slides:headless-export-done', (e, result: unknown) => {
    const settle = headlessExportWaiters.get(e.sender.id)
    if (!settle) return
    headlessExportWaiters.delete(e.sender.id)
    const state = result as { ok?: unknown; error?: unknown } | null
    settle({
      ok: state?.ok === true,
      ...(typeof state?.error === 'string' ? { error: state.error } : {}),
    })
  })

  // ── Show fullscreen: macOS native fullscreen is an animated Space transition, so
  // the slideshow would render windowed for ~1s mid-flight. Instead one call covers
  // everything while the show's black root hides the relayout: the tab view bleeds
  // over the tab strip (shell hook) and the window snaps via simpleFullScreen (same
  // trick as the audience window in presenter-show.ts). The renderer skips HTML
  // fullscreen on macOS entirely. Snap is skipped when the user already fullscreened
  // the window into its own Space; Windows/Linux keep HTML fullscreen (instant there)
  // and only need the bleed. Release is debounced: React strict-mode remounts and
  // presenter→show handoffs flip off→on within a tick, and honoring the off
  // immediately makes the window visibly bounce. ──
  let showFsRelease: ReturnType<typeof setTimeout> | null = null
  ipcMain.handle('slides:show-fullscreen', (e, on: boolean) => {
    // a detached editor window fullscreens itself, never the shell behind it
    const win = hostWindowFor(e.sender)
    if (!win || win.isDestroyed()) return
    const wc = e.sender
    if (showFsRelease) {
      clearTimeout(showFsRelease)
      showFsRelease = null
    }
    if (on) {
      showChrome.setBleed?.(wc, true)
      if (process.platform === 'darwin' && !win.isFullScreen()) {
        win.setFullScreenable(false)
        if (!win.isSimpleFullScreen()) win.setSimpleFullScreen(true)
      }
      // The snap can leave the window's first responder on the shell chrome view, so
      // keys land in the tab-strip renderer (Esc dead until a click on the show).
      // win.focus() must NOT be used here — it focuses the shell renderer itself.
      // Focus the tab's webContents now and once more on the next tick (the snap's
      // responder change lands async). HTML fullscreen used to do this implicitly.
      wc.focus()
      setTimeout(() => {
        if (!wc.isDestroyed()) wc.focus()
      }, 50)
    } else {
      showFsRelease = setTimeout(() => {
        showFsRelease = null
        if (!wc.isDestroyed()) showChrome.setBleed?.(wc, false)
        if (win.isDestroyed()) return
        if (process.platform === 'darwin') {
          if (win.isSimpleFullScreen()) win.setSimpleFullScreen(false)
          win.setFullScreenable(true)
        }
      }, 150)
    }
  })

  // ── Chat attachments (slides:files-*) ──
  registerAttachmentIpc()

  // ── Generate hand-off from the shell's "make" window (slides:handoff-*) ──
  registerGenerateHandoffIpc()
  registerSlidesTemplateBytesIpc(ipcMain, (wcId) => sessions.get(wcId)?.opened)

  // ── Presenter-view multi-screen show (registered inside registerSlidesIpc: shell
  // aggregate mode only calls this function) ──
  registerPresenterIpc()

  registerSlidesOnlyAiIpc()
}

// ── project-store IPC (standalone mode) ───────────────────────────────────
// In shell mode docs-main.registerProjectIpc registers these centrally (idempotent guard,
// registers once). Slides standalone calls this function.

let slidesProjectStore: ProjectStore | null = null
let slidesProjectIpcRegistered = false

function getSlidesProjectStore(): ProjectStore {
  if (!slidesProjectStore) slidesProjectStore = new ProjectStore(app.getPath('userData'))
  return slidesProjectStore
}

export function registerProjectIpc(): void {
  if (slidesProjectIpcRegistered) return
  slidesProjectIpcRegistered = true

  ipcMain.handle(
    'project:resolveChat',
    (_event, args: { filePath: string | null; tempChatId?: string }) => {
      const store = getSlidesProjectStore()
      store.ensureDefaultProject()
      if (!args.filePath) {
        return { projectId: 'default', chatId: args.tempChatId ?? `unsaved-${Date.now()}` }
      }
      return store.resolveChatForFile(args.filePath)
    },
  )

  ipcMain.handle(
    'project:appendChat',
    (
      _event,
      args: {
        projectId: string
        chatId: string
        role: 'user' | 'assistant'
        text: string
        tools?: Array<{
          name: string
          summary: string
          isError?: boolean
          input?: string
          output?: string
        }>
        attachments?: Array<{ name: string; path?: string; ext?: string; sizeBytes?: number }>
        scope?: { label: string; text?: string }
        /** skill chips of a user message; the store bounds and filters them */
        skills?: unknown
        ai?: unknown
      },
    ) => {
      if (args.role !== 'user' && args.role !== 'assistant') {
        throw new Error(`Invalid chat role: ${String(args.role)}`)
      }
      if (typeof args.text !== 'string' || args.text.length > 200_000) {
        throw new Error('Invalid chat text: must be a string up to 200000 chars')
      }
      if (args.tools && !Array.isArray(args.tools)) throw new Error('Invalid chat tools')
      if (args.attachments && !Array.isArray(args.attachments)) {
        throw new Error('Invalid chat attachments')
      }
      const msg: Parameters<ProjectStore['appendChatMessage']>[2] = {
        role: args.role,
        text: args.text,
      }
      if (args.tools) msg.tools = args.tools
      if (args.attachments) msg.attachments = args.attachments
      if (args.scope) msg.scope = args.scope
      if (args.ai === 'solar') msg.ai = 'solar'
      if (Array.isArray(args.skills)) msg.skills = args.skills as NonNullable<typeof msg.skills>

      getSlidesProjectStore().appendChatMessage(args.projectId, args.chatId, msg)
    },
  )

  ipcMain.handle(
    'project:loadChat',
    (_event, args: { projectId: string; chatId: string; limit?: number }) => {
      return getSlidesProjectStore().loadChat(args.projectId, args.chatId, args.limit ?? 200)
    },
  )

  ipcMain.handle(
    'project:rebindChat',
    (
      _event,
      args: { projectId: string; tempChatId: string; newChatId?: string; newFilePath?: string },
    ) => {
      const store = getSlidesProjectStore()
      if (args.newFilePath) {
        return store.rebindChatToFile(args.projectId, args.tempChatId, args.newFilePath)
      }
      if (args.newChatId) store.rebindChat(args.projectId, args.tempChatId, args.newChatId)
      return { projectId: args.projectId, chatId: args.newChatId ?? args.tempChatId }
    },
  )
}

/** hidden export windows: webContents id -> the PDF path the renderer must write */
const headlessExportTargets = new Map<number, string>()
/** settled by 'slides:headless-export-done' (or by the renderer dying) */
const headlessExportWaiters = new Map<number, (result: HeadlessSlidesReport) => void>()

interface HeadlessSlidesReport {
  ok: boolean
  error?: string
}

/**
 * Render `input` to `outPath` with no visible window: a hidden slides
 * renderer opens the deck through the normal pending-open queue, rasterizes
 * every visible page offscreen exactly as the File menu export does, and
 * hands the PNGs to the same hidden print window (main/pdf-export.ts).
 */
export async function exportSlidesPdfHeadless(
  input: string,
  outPath: string,
  timeoutMs = 300_000,
): Promise<void> {
  registerSlidesIpc()
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 840,
    webPreferences: {
      preload: runtime.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  const wcId = win.webContents.id
  trackSlidesWebContents(win.webContents)
  pendingByWc.set(wcId, input)
  headlessExportTargets.set(wcId, outPath)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const report = await new Promise<HeadlessSlidesReport>((resolve) => {
      headlessExportWaiters.set(wcId, resolve)
      win.webContents.on('render-process-gone', (_event, details) =>
        resolve({ ok: false, error: `slides renderer stopped (${details.reason})` }),
      )
      timer = setTimeout(
        () => resolve({ ok: false, error: `slides export timed out after ${timeoutMs}ms` }),
        timeoutMs,
      )
      void win.webContents.loadURL(rendererUrl(runtime.rendererDevUrl, 'slides'))
    })
    if (!report.ok) throw new Error(report.error ?? 'slides export failed')
  } finally {
    if (timer) clearTimeout(timer)
    headlessExportWaiters.delete(wcId)
    headlessExportTargets.delete(wcId)
    pendingByWc.delete(wcId)
    if (!win.isDestroyed()) win.destroy()
  }
}

export function createSlidesWindow(openPath?: string | null): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    title: `${PRODUCT_NAME} Slides`,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: { color: '#ffffff', symbolColor: '#444444', height: 40 },
        }),
    webPreferences: {
      preload: runtime.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  trackSlidesWebContents(win.webContents)
  standaloneWindows.set(win.webContents.id, win)
  const standaloneWcId = win.webContents.id
  win.on('closed', () => standaloneWindows.delete(standaloneWcId))
  // The focused window owns the process-global menu-command target and the app
  // menu (the shell's tab manager re-claims both on its own window's focus)
  win.on('focus', () => {
    setActiveSlidesWebContents(win.webContents)
    installSlidesMenu()
  })
  // Titles are owned by the main process (initial file name, Save As updates);
  // the renderer's static <title> must not overwrite them
  win.on('page-title-updated', (event) => event.preventDefault())
  // Close guard for standalone-window mode (tab mode runs the same flow via the shell's tab-manager/window-close path)
  win.on('close', (event) => {
    if (!slidesIsDirty(win.webContents.id)) return
    event.preventDefault()
    void requestSlidesClose(win.webContents, win).then((proceed) => {
      // destroy() exits bypassing this handler (close() would re-enter the guard)
      if (proceed && !win.isDestroyed()) win.destroy()
    })
  })

  void win.loadURL(rendererUrl(runtime.rendererDevUrl, 'slides'))

  if (openPath) {
    win.setTitle(basename(openPath))
    win.webContents.once('did-finish-load', async () => {
      try {
        const result = await openAndBuild(win.webContents, openPath, 1280)
        win.webContents.send('slides:opened', result)
      } catch {
        /* ignore */
      }
    })
  }
  return win
}

/** per-webContents background setter: opaque white while (re)loading, flipped
 * to transparent by consume-pending-open once the renderer has mounted, so the
 * vibrancy hole never shows the raw desktop behind an unpainted page */
const vibFlip = new Map<number, (color: string) => void>()

function armVibrancy(view: WebContentsView): void {
  if (process.platform !== 'darwin') return
  const setColor = (c: string) => view.setBackgroundColor(c)
  setColor('#ffffff')
  // view.webContents becomes undefined after destroy, so grab the id beforehand
  const wcId = view.webContents.id
  vibFlip.set(wcId, setColor)
  view.webContents.on('did-start-loading', () => setColor('#ffffff'))
  view.webContents.once('destroyed', () => vibFlip.delete(wcId))
}

/** Tab version of createSlidesWindow: same runtime/IPC, hosted in the shell's WebContentsView */
export function createSlidesView(openPath?: string | null): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  registerSlidesIpc()
  trackSlidesWebContents(view.webContents)
  armVibrancy(view)
  // The renderer calls consumePendingOpen on mount; use that to avoid a did-finish-load timing race
  if (openPath) pendingByWc.set(view.webContents.id, openPath)
  // mode=tab: the shell's tab strip owns the traffic lights / caption buttons,
  // so the ribbon must not reserve space for them
  void view.webContents.loadURL(rendererUrl(runtime.rendererDevUrl, 'slides', { mode: 'tab' }))
  return view
}

/** Items the shell injects into the File menu (e.g. Back to Home) */
let extraFileMenuItems: Electron.MenuItemConstructorOptions[] = []
export function setSlidesExtraFileMenuItems(items: Electron.MenuItemConstructorOptions[]): void {
  extraFileMenuItems = items
}

/** Shell-built File-menu entries for the open document (make another document
 *  from it, its sources, the documents made from it); asked at every build */
let documentLinkMenuItems: (() => Electron.MenuItemConstructorOptions[]) | null = null
export function setSlidesDocumentLinkMenuItems(
  items: (() => Electron.MenuItemConstructorOptions[]) | null,
): void {
  documentLinkMenuItems = items
}

/** Tab mode: Cmd+W closes the current tab rather than the whole shell window */
let closeActiveTabHook: (() => void) | null = null
export function setSlidesCloseTabHook(fn: (() => void) | null): void {
  closeActiveTabHook = fn
}

export function buildSlidesMenu(): Menu {
  const send = (cmd: string) =>
    (windowRefs.activeWebContents ?? BrowserWindow.getFocusedWindow()?.webContents)?.send(
      'slides:menu',
      cmd,
    )
  const isMac = process.platform === 'darwin'
  const labels = appMenuLabels(getUiLang())
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [macAppMenuTemplate(labels)] : []),
    {
      label: tm('menuFile'),
      submenu: [
        { label: tm('menuOpen'), accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        {
          // Detached second editor window on the same saved file: it attaches to
          // the shared session (openAndBuild), so both windows co-edit live
          label: tm('menuOpenNewWindow'),
          click: () => {
            const wc = windowRefs.activeWebContents ?? BrowserWindow.getFocusedWindow()?.webContents
            const path = wc ? sessions.get(wc.id)?.path : undefined
            if (path) createSlidesWindow(path)
          },
        },
        ...(extraFileMenuItems.length > 0
          ? [{ type: 'separator' as const }, ...extraFileMenuItems]
          : []),
        ...(documentLinkMenuItems?.() ?? []),
        { type: 'separator' },
        { label: tm('menuSave'), accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: tm('menuSaveAs'), accelerator: 'CmdOrCtrl+Shift+S', click: () => send('save-as') },
        { type: 'separator' },
        // The ribbon's File tab is Windows-only, so without these macOS had no way
        // to export or print at all
        { label: tm('menuExportPdf'), click: () => send('export-pdf') },
        { label: tm('menuExportVideo'), click: () => send('export-video') },
        { label: tm('menuExportImages'), click: () => send('export-images') },
        { label: tm('menuExportImagesJpg'), click: () => send('export-images-jpg') },
        { label: tm('menuPrint'), accelerator: 'CmdOrCtrl+P', click: () => send('print') },
        { type: 'separator' },
        // tab mode: the item closes the focused tab or window, never the app,
        // so it is named and bound like every other editor's Close
        closeActiveTabHook
          ? {
              label: tm('menuClose'),
              accelerator: 'CmdOrCtrl+W',
              click: () => closeActiveTabHook?.(),
            }
          : isMac
            ? { role: 'close' as const, label: tm('menuClose') }
            : { role: 'quit' as const, label: tm('menuQuit') },
      ],
    },
    {
      label: tm('menuEdit'),
      submenu: [
        // Undo/redo are sent to the renderer: text-editing state uses native execCommand, otherwise document history
        { label: tm('menuUndo'), accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
        { label: tm('menuRedo'), accelerator: 'Shift+CmdOrCtrl+Z', click: () => send('redo') },
        { type: 'separator' },
        // Cut/copy/paste forward the same way: in text state the renderer calls back to the native clipboard; in canvas state the element clipboard is used
        { label: tm('menuCut'), accelerator: 'CmdOrCtrl+X', click: () => send('cut') },
        { label: tm('menuCopy'), accelerator: 'CmdOrCtrl+C', click: () => send('copy') },
        { label: tm('menuPaste'), accelerator: 'CmdOrCtrl+V', click: () => send('paste') },
        { role: 'selectAll', label: labels.selectAll },
      ],
    },
    {
      label: tm('menuView'),
      submenu: [
        { label: tm('menuZoomIn'), accelerator: 'CmdOrCtrl+=', click: () => send('zoom-in') },
        { label: tm('menuZoomOut'), accelerator: 'CmdOrCtrl+-', click: () => send('zoom-out') },
        {
          label: tm('menuActualSize'),
          accelerator: 'CmdOrCtrl+0',
          click: () => send('zoom-reset'),
        },
        { type: 'separator' },
        toggleDevToolsItem(labels),
      ],
    },
    helpMenuTemplate(labels),
  ]
  return Menu.buildFromTemplate(template)
}

export function installSlidesMenu(): void {
  Menu.setApplicationMenu(buildSlidesMenu())
}

/**
 * Attach a proxy to the main process's global fetch. Environment variables take priority;
 * otherwise, after app ready, read the system proxy via session.resolveProxy() (the critical
 * path for packaged builds launched by double-click).
 */
async function applyMainProcessProxy(): Promise<void> {
  const setDispatcher = async (proxyUrl: string) => {
    try {
      const dispatcher = await installProxyRoutingDispatcher({ proxyUrl })
      setAiProxyRouteResolver((url) => dispatcher.routeFor(url))
      // strip user:pass credentials before logging
      console.log('[proxy] main-process fetch via', redactProxyUrl(proxyUrl))
    } catch (e) {
      console.warn('[proxy] failed to set proxy dispatcher:', e)
    }
  }
  const envProxy = resolveProxyUrlFromEnv(process.env)
  if (envProxy) {
    await setDispatcher(envProxy)
    return
  }
  // No environment variables: read the system proxy (requires app ready)
  try {
    await app.whenReady()
    // PAC/rule proxies answer per-host: probe a host the AI providers actually target
    const resolved = await electronSession.defaultSession.resolveProxy('https://api.anthropic.com/')
    // resolveProxy returns strings like "PROXY 127.0.0.1:1087" or "DIRECT"
    const m = /PROXY\s+([^;]+)/i.exec(resolved || '')
    if (m) {
      await setDispatcher(`http://${m[1].trim()}`)
    } else {
      console.log('[proxy] system proxy = DIRECT, no dispatcher set')
    }
  } catch (e) {
    console.warn('[proxy] resolveProxy failed:', e)
  }
}

export function startSlidesStandalone(): void {
  registerRendererScheme()
  installNavigationGuard(app)
  installContextMenu(app, () => contextMenuLabels(getUiLang()))
  // Optional debug switch: enable CDP only in dev with SLIDES_CDP_PORT explicitly set (for
  // automated testing/troubleshooting); packaged builds (isPackaged) are unaffected.
  if (!app.isPackaged && process.env.SLIDES_CDP_PORT) {
    app.commandLine.appendSwitch('remote-debugging-port', process.env.SLIDES_CDP_PORT)
    app.commandLine.appendSwitch('remote-allow-origins', '*')
  }
  // GENOFFICE_USER_DATA: test drivers point this at a scratch dir so automated
  // instances get their own userData AND single-instance lock (the lock is scoped
  // to userData), allowing parallel instances alongside a normal dev run.
  if (!app.isPackaged && process.env.GENOFFICE_USER_DATA) {
    app.setPath('userData', process.env.GENOFFICE_USER_DATA)
  }
  // The main process's Node fetch (undici) does not use the system proxy by default, so access
  // from mainland China to overseas LLM APIs like api.anthropic.com hits ETIMEDOUT on direct
  // connections. Route the global dispatcher through the proxy; the renderer (Chromium) uses
  // the system proxy on its own and is unaffected. Prefer environment variables (terminal
  // launches); packaged builds launched by double-click don't inherit terminal environment
  // variables, so fall back to Electron session.resolveProxy() reading the system proxy
  // settings.
  void applyMainProcessProxy()
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  // Standalone owns the process (in the shell, the shell does this): the subscription
  // programs started for AI runs must not outlive the app
  app.on('will-quit', () => shutdownSubscriptionChildren())
  process.on('exit', () => shutdownSubscriptionChildren())

  app.on('open-file', (event, path) => {
    event.preventDefault()
    if (app.isReady()) {
      const win = BrowserWindow.getAllWindows()[0]
      if (win) {
        openAndBuild(win.webContents, path, 1280).then((r) =>
          win.webContents.send('slides:opened', r),
        )
        win.focus()
      } else createSlidesWindow(path)
    } else pendingOpenPath = path
  })

  const argPath = process.argv.find((a) => a.toLowerCase().endsWith('.pptx'))
  if (argPath && existsSync(argPath)) pendingOpenPath = argPath

  app.whenReady().then(async () => {
    installRendererProtocol({ slides: join(__dirname, '../renderer') })
    setUiLang(normalizeLang(process.env.GENOFFICE_LANG ?? app.getLocale()))
    registerSlidesIpc()
    registerAiIpc()
    registerProjectIpc()
    Menu.setApplicationMenu(buildSlidesMenu())
    const win = createSlidesWindow(pendingOpenPath)
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createSlidesWindow()
    })

    // Test-only: with SLIDES_SMOKE_SHOT=/path, take a screenshot after loading and quit
    if (!app.isPackaged && process.env.SLIDES_SMOKE_SHOT) {
      win.webContents.once('did-finish-load', async () => {
        await new Promise((r) => setTimeout(r, 1800))
        try {
          const info = await win.webContents.executeJavaScript(
            `({ thumbs: document.querySelectorAll('.thumb').length,` +
              ` canvases: document.querySelectorAll('canvas').length,` +
              ` empty: !!document.querySelector('.empty') })`,
          )

          console.log('SMOKE_INFO=' + JSON.stringify(info))
          const png = await win.webContents.capturePage()
          const { writeFileSync } = await import('node:fs')
          writeFileSync(process.env.SLIDES_SMOKE_SHOT!, png.toPNG())

          console.log('SMOKE_SHOT_OK')
        } catch (e) {
          console.error('SMOKE_ERR', e)
        }
        app.quit()
      })
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

/** XML attribute text → string (the predefined entities and numeric character references) */
function decodeXmlAttr(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? parseInt(dec, 10) : NaN
    if (Number.isFinite(code)) return code <= 0x10ffff ? String.fromCodePoint(code) : m
    return named[String(name).toLowerCase()] ?? m
  })
}
