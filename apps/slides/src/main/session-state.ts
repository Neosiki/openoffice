/**
 * Shared main-process state for GenOffice Slides, extracted from slides-main.ts so
 * the IPC modules (slides-main, ai-ipc, presenter-show) can share it:
 * per-renderer sessions, snapshot undo/redo history, runtime paths, window
 * references, and RenderSlide rebuild helpers.
 */
import { BrowserWindow, webContents } from 'electron'
import type { WebContents } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { RecoveryIdentity, SaveDiskState } from '@genoffice/electron-utils'
import { DocumentPassword } from '@genoffice/electron-utils/document-password'
import {
  loadPart,
  materializeSlide,
  parseClrMap,
  parseTheme,
  partHead,
  resolveSchemeColor,
  setViewSettings,
  type EmbeddedFontFace,
  type OpenedPptx,
  type PageMasterKind,
  type Part,
  type Slide,
  type SlideSize,
  type SlideElement,
  type TextElement,
  type ViewSettings,
} from '@genoffice/pptx-engine'
import {
  buildRenderSlide,
  type FontMetricsProvider,
  type RenderSlide,
} from '@genoffice/pptx-render'
import { createSystemFontMetrics, deckFontsFrom, resetFontRegistry, type DeckFonts } from './fonts'
import { tiffToPng } from './tiff-decode'
import { neutralizeJpegOrientation } from './jpeg-orientation'
import { displayMime } from './media-mime'
import type { DeckView, SlideUpdate } from '../shared/ipc'

export interface RuntimePaths {
  preloadPath: string
  rendererDevUrl?: string | undefined
  rendererFilePath?: string | undefined
  /** Shell router used to open exported PDFs in a new GenOffice tab. */
  openGeneratedPath?: (path: string) => boolean
  /**
   * Project folders (spec 6): the folder an untitled document's save dialog
   * opens in for this view, or null for the default save folder.
   */
  newDocumentDir?: (webContentsId: number) => Promise<string | null>
  /**
   * Project folders (spec 6): write a new deck the AI made for this view into
   * the project its panel chose (the shell picks the folder and a free name,
   * never over a file); resolves to the path written, or null without a project.
   */
  writeNewDocument?: (
    webContentsId: number,
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<string | null>
}

export const runtime: RuntimePaths = {
  preloadPath: join(__dirname, '../preload/index.js'),
  rendererDevUrl: process.env.ELECTRON_RENDERER_URL,
  rendererFilePath: join(__dirname, '../renderer/index.html'),
}

export function configureSlidesRuntime(paths: RuntimePaths): void {
  runtime.preloadPath = paths.preloadPath
  runtime.rendererDevUrl = paths.rendererDevUrl
  runtime.rendererFilePath = paths.rendererFilePath
  runtime.openGeneratedPath = paths.openGeneratedPath
  runtime.newDocumentDir = paths.newDocumentDir
  runtime.writeNewDocument = paths.writeNewDocument
}

export function openPasswordOf(session: Session): DocumentPassword {
  return (session.openPassword ??= new DocumentPassword())
}

// One session per renderer process (standalone window or shell tab), keyed by webContents.id
export interface Session {
  path: string
  opened: OpenedPptx
  fitWidthPx: number
  undoStack: HistorySnapshot[]
  redoStack: HistorySnapshot[]
  /** What the renderer shows and has picked, as it last told */
  view?: DeckView | undefined
  /** Grid and guides as set in this session: undo does not take them back */
  deckView?: Partial<Omit<ViewSettings, 'showGuides'>>
  /** Split-view save guard (@genoffice/electron-utils/save-conflict): the disk
   *  snapshot of `path` this deck last read or wrote. Recorded at open and
   *  after every successful save. */
  diskState?: SaveDiskState
  openPassword?: DocumentPassword
  /** Nested history transaction used to collapse an AI tool/run into one undo step. */
  historyBatch?: {
    depth: number
    undoStart: number
    before: HistorySnapshot
  }
  /** Rollback points for the AI panel's Snapshots list, keyed by id (one per AI run that edited the deck). */
  aiSnapshots?: Map<number, HistorySnapshot>
  /** Edits that only touch archive entries (notes/comments; element-level dirty cannot detect them), reset after save */
  metaDirty?: boolean
  /** An untitled copy (a skill template's, spec 5.7): its first save asks where instead of using the drafts folder */
  askPathOnFirstSave?: boolean
  /** the file name that first save suggests */
  firstSaveName?: string | undefined
  /**
   * The crash-recovery copy of a deck without a path: an untitled deck's own
   * slot (made on its first copy), or the copy it was restored from (an
   * untitled copy, or a file copy whose original is missing). Dropped once the
   * deck is saved to a path.
   */
  recoveryId?: RecoveryIdentity
  /** Monotonic count of metaDirty transitions, so a save can tell a notes/comments
      edit committed while its write was streaming from one the write carried. */
  metaRev?: number
  /** How often the deck has become its file: a state in the history that is clean is so for one of these */
  saveSeq?: number
  /** The last arrow-key nudge: what it was, when, and the undo step it is in */
  nudge?: { what: string; at: number; step: HistorySnapshot } | undefined
  /** Transform preview gesture in progress (the first preview already pushed an undo snapshot; later previews/final commit do not) */
  transformPreview?: boolean
  /** Redo stack as it was before the preview gesture's pushHistory cleared it; a cancel puts it back */
  previewRedo?: HistorySnapshot[]
  /** Width of the object before the preview gesture (EMU) */
  previewFrom?: number
  /** The part currently edited in master view (exception to the fidelity rule: only that part is written back) */
  masterEdit?: {
    partPath: string
    slide: Slide
    /** the notes or handout master, on the page of those and not a slide */
    page?: {
      kind: PageMasterKind
      size: SlideSize
      fitWidthPx: number
      /** PowerPoint's own is shown: the deck has none until the first edit writes it */
      pending: boolean
    }
  } | null
  /** Undo in the master views: the step they were entered on, and how many are taken back */
  masterSteps?: { floor: HistorySnapshot | undefined; taken: number } | undefined
  /** A history-state notification is already queued for this session (coalesces per task) */
  historyNotifyScheduled?: boolean
  /** A deck-changed broadcast is already queued for this session (coalesces per task) */
  deckBroadcastScheduled?: boolean
  /** One entry per queued edit; null requires a full resync, otherwise patches coalesce. */
  deckBroadcastUpdates?: Array<SlideUpdate | null>
  /** Monotonic sequence of the last journaled op entry (collab groundwork) */
  opSeq?: number
  /** Applied-op journal, capped ring — the attachment point for a future sync transport */
  opLog?: OpLogEntry[]
}
export const sessions = new Map<number, Session>()

/** Flag an archive-only edit (notes/comments) and advance the save-snapshot counter. */
export function markMetaDirty(session: Session): void {
  session.metaDirty = true
  session.metaRev = (session.metaRev ?? 0) + 1
}

export function sessionDirty(session: Session): boolean {
  return (
    !!session.metaDirty ||
    session.opened.deck.slides.some(
      (s) => s.structureDirty || s.elements.some((el) => el.dirty || el.dirtyTransform),
    )
  )
}

/** The deck is what its file says now; `metaRev` is what the write carried of the archive-only edits. */
export function markSaved(session: Session, metaRev: number): void {
  if ((session.metaRev ?? 0) === metaRev) session.metaDirty = false
  session.saveSeq = (session.saveSeq ?? 0) + 1
}

// ── Op journal (collab groundwork) ──────────────────────────────────────
// Every applied transaction appends its records here in order. Snapshot restores
// (undo/redo/AI rollback) append a `reset` marker instead of inverse entries: a
// consumer that cannot invert must full-resync past one. Payloads (e.g. picture
// bytes) are kept verbatim; content-addressing them is the transport layer's job.
export interface OpLogEntry {
  seq: number
  source: 'edit' | 'batch' | 'script' | 'generate' | 'reset'
  ops: Array<{ op: { op: string; [k: string]: unknown }; slideId?: string; created?: string[] }>
}
const OP_LOG_MAX = 200

export function journalOps(
  session: Session,
  source: Exclude<OpLogEntry['source'], 'reset'>,
  records: Array<{
    op: { op: string; [k: string]: unknown }
    slideId?: string
    created?: string[]
  }>,
): void {
  if (records.length === 0) return
  const seq = (session.opSeq = (session.opSeq ?? 0) + 1)
  const log = (session.opLog ??= [])
  log.push({
    seq,
    source,
    ops: records.map((r) => ({
      op: r.op,
      ...(r.slideId ? { slideId: r.slideId } : {}),
      ...(r.created ? { created: r.created } : {}),
    })),
  })
  while (log.length > OP_LOG_MAX) log.shift()
}

// ── Undo/redo (snapshot-based) ─────────────────────────────────────────
// The document's source of truth lives in the main process (deck.slides mutated in place +
// archive.entries surgery), so history lives here too: snapshot both before every edit.
// slides needs a deep copy (elements are mutated in place); entries only needs a shallow Map
// copy (parts are never changed in place, only replaced wholesale).
export interface HistorySnapshot {
  slides: Slide[]
  entries: Map<string, Part>
  size: { cx: number; cy: number }
  /** archive-only edits (notes, theme) flag the session, so undo must restore that too */
  metaDirty: boolean
  /** the save this state is the file of (Session.saveSeq); null when it was never saved */
  savedAs: number | null
  /** what the edit between this state and its neighbor in the stack was made on */
  view?: DeckView | undefined
}
const MAX_HISTORY = 50

function trimHistory(stack: HistorySnapshot[]): void {
  while (stack.length > MAX_HISTORY) stack.shift()
}

export function takeSnapshot(session: Session): HistorySnapshot {
  return {
    slides: structuredClone(session.opened.deck.slides),
    entries: new Map(session.opened.archive.entries.parts()),
    size: { ...session.opened.deck.size },
    metaDirty: !!session.metaDirty,
    savedAs: sessionDirty(session) ? null : (session.saveSeq ?? 0),
    view: session.view,
  }
}

// slides must be deep-copied: restoreSnapshot hands them to the live deck, which mutates in place
function cloneSnapshot(snap: HistorySnapshot): HistorySnapshot {
  return {
    slides: structuredClone(snap.slides),
    entries: new Map(snap.entries),
    size: { ...snap.size },
    metaDirty: snap.metaDirty,
    savedAs: snap.savedAs,
  }
}

/**
 * Tell the renderer whether undo/redo have anything to apply (drives the QAT
 * button gray states). Deferred with setImmediate so no-op handlers that push
 * a snapshot and then pop it back in the same turn report the settled state,
 * and multiple stack changes per turn coalesce into one message.
 */
export function scheduleHistoryNotify(session: Session): void {
  if (session.historyNotifyScheduled) return
  session.historyNotifyScheduled = true
  setImmediate(() => {
    session.historyNotifyScheduled = false
    pruneMediaSources(session)
    // A shared session (second window on the same file, presenter audience) has
    // several attached webContents; the undo/redo button states change for all.
    for (const id of attachedIds(session)) {
      webContents.fromId(id)?.send('slides:history-changed', {
        canUndo: session.undoStack.length > 0,
        canRedo: session.redoStack.length > 0,
      })
    }
  })
}

/** webContents ids currently mapped to this session (aliased entries included). */
export function attachedIds(session: Session): number[] {
  const ids: number[] = []
  for (const [id, s] of sessions) if (s === session) ids.push(id)
  return ids
}

/**
 * View-only attachments (presenter audience windows). They receive broadcasts
 * but cannot save, so they must not count as "someone still holds this
 * document" in close guards.
 */
export const viewerWcIds = new Set<number>()

/** Attached windows that can actually edit/save the session. */
export function editorAttachedIds(session: Session): number[] {
  return attachedIds(session).filter((id) => !viewerWcIds.has(id))
}

/**
 * Push the session's current render state to every attached window (coalesced
 * per task, like scheduleHistoryNotify, so it fires after the handler's own
 * post-processing). No-op for the ordinary single-window session; with a second
 * window on the same file this is what makes one side's edit appear on the
 * other. The originating window applies its handler's return value and simply
 * receives the same state again.
 */
export function scheduleDeckBroadcast(session: Session): void {
  ;(session.deckBroadcastUpdates ??= []).push(null)
  if (session.deckBroadcastScheduled) return
  session.deckBroadcastScheduled = true
  setImmediate(() => {
    session.deckBroadcastScheduled = false
    const updates = session.deckBroadcastUpdates ?? []
    session.deckBroadcastUpdates = undefined
    const ids = attachedIds(session)
    if (ids.length < 2) return
    const last = updates.at(-1)
    const partial = last && updates.every((update) => update !== null)
    const changed = new Map<string | undefined, RenderSlide>()
    if (partial) {
      for (const update of updates) {
        for (const slide of update!.slides) changed.set(slide.partPath, slide)
      }
    }
    const payload = {
      ...(partial ? { order: last.order } : {}),
      slides: partial
        ? [...changed.values()].filter((s) => last.order.includes(s.partPath!))
        : buildAllRenderSlides(session.opened, session.fitWidthPx),
      size: { cx: session.opened.deck.size.cx, cy: session.opened.deck.size.cy },
    }
    for (const id of ids) webContents.fromId(id)?.send('slides:deck-changed', payload)
  })
}

/** Call before an edit operation: push onto the undo stack and clear the redo stack. */
export function pushHistory(session: Session): void {
  session.undoStack.push(takeSnapshot(session))
  trimHistory(session.undoStack)
  session.redoStack = []
  scheduleHistoryNotify(session)
}

/** Undo (-1) or redo (1) one step; false when there is none */
export function stepHistory(session: Session, by: -1 | 1): boolean {
  settleStaleHistoryBatch(session)
  const [from, to] =
    by < 0 ? [session.undoStack, session.redoStack] : [session.redoStack, session.undoStack]
  const step = from.pop()
  if (!step) return false
  to.push({ ...takeSnapshot(session), view: step.view })
  restoreSnapshot(session, step)
  session.view = step.view
  scheduleHistoryNotify(session)
  scheduleDeckBroadcast(session)
  return true
}

/** Begin a nestable transaction. Individual edit handlers keep their normal rollback behavior. */
export function beginHistoryBatch(session: Session): void {
  if (session.historyBatch) {
    session.historyBatch.depth += 1
    return
  }
  session.historyBatch = {
    depth: 1,
    undoStart: session.undoStack.length,
    before: takeSnapshot(session),
  }
}

/**
 * End a transaction and collapse every successful edit since begin into the pre-transaction
 * snapshot. Failed/no-op handlers can continue popping their own snapshots safely.
 * Returns the pre-transaction snapshot when the outermost end collapsed real edits (null otherwise),
 * so the caller can register it as an AI-panel rollback point.
 */
export function endHistoryBatch(session: Session): HistorySnapshot | null {
  const batch = session.historyBatch
  if (!batch) return null
  batch.depth -= 1
  if (batch.depth > 0) return null
  session.historyBatch = undefined
  if (session.undoStack.length <= batch.undoStart) return null
  session.undoStack.splice(batch.undoStart)
  session.undoStack.push(batch.before)
  trimHistory(session.undoStack)
  scheduleHistoryNotify(session)
  return batch.before
}

/** Preserve the old deck and its history when AI replaces the entire presentation. */
export function carryHistoryForReplacement(
  previous: Session | undefined,
  replacement: Session,
): void {
  if (!previous) return
  pushHistory(previous)
  replacement.undoStack = previous.undoStack
  replacement.redoStack = previous.redoStack
  replacement.historyBatch = previous.historyBatch
  replacement.aiSnapshots = previous.aiSnapshots
  // none of the states of the old deck is what the new one's file says
  replacement.saveSeq = (previous.saveSeq ?? 0) + 1
  scheduleHistoryNotify(replacement)
}

const MAX_AI_SNAPSHOTS = 20
let nextAiSnapshotId = 1

/** Register a rollback point (stored as its own copy; `snap` typically also sits on the undo stack). */
export function registerAiSnapshot(session: Session, snap: HistorySnapshot): number {
  const map = (session.aiSnapshots ??= new Map())
  const id = nextAiSnapshotId++
  map.set(id, cloneSnapshot(snap))
  while (map.size > MAX_AI_SNAPSHOTS) map.delete(map.keys().next().value as number)
  return id
}

/** Roll the deck back to a registered AI snapshot; the pre-rollback state becomes one undo step. */
export function restoreAiSnapshot(session: Session, id: number): boolean {
  const snap = session.aiSnapshots?.get(id)
  if (!snap) return false
  pushHistory(session)
  restoreSnapshot(session, snap)
  session.aiSnapshots?.delete(id)
  return true
}

export function restoreSnapshot(session: Session, snap: HistorySnapshot): void {
  // Clone: the live deck mutates elements in place, so handing a snapshot's own
  // arrays over would let later edits rewrite history still referenced by the
  // other stack (undo → edit → redo would replay mutated state).
  const fresh = cloneSnapshot(snap)
  session.opened.deck.slides = fresh.slides
  session.opened.deck.size = fresh.size
  // a state that was the file before a later save is not what the file says any more
  session.metaDirty =
    fresh.metaDirty || (fresh.savedAs !== null && fresh.savedAs !== (session.saveSeq ?? 0))
  session.opened.archive.entries.restore(fresh.entries)
  if (session.deckView && setViewSettings(session.opened, session.deckView))
    session.metaDirty = true
  // The journal cannot express a snapshot jump as ops; mark the divergence so a
  // future consumer knows to full-resync rather than replay across it.
  if (session.opLog?.length) {
    const seq = (session.opSeq = (session.opSeq ?? 0) + 1)
    session.opLog.push({ seq, source: 'reset', ops: [] })
    while (session.opLog.length > OP_LOG_MAX) session.opLog.shift()
  }
}

/**
 * Close a history batch that outlived its run: an AI tool path that
 * throws between begin and end would otherwise leave historyBatch set forever,
 * and undo/redo — which refuse to run mid-batch — would silently do nothing for
 * the rest of the session. Collapsing here keeps the run's edits as one step.
 */
export function settleStaleHistoryBatch(session: Session): void {
  while (session.historyBatch) {
    const collapsed = endHistoryBatch(session)
    if (collapsed) registerAiSnapshot(session, collapsed)
  }
}

// ── Window references (shell tab mode + active renderer tracking) ──────
export const windowRefs = {
  /** Parent window for dialogs in tab mode (the shell's single BrowserWindow) */
  shellWindow: null as BrowserWindow | null,
  /** Currently active slides renderer (window or tab view) — target of menu commands; the shell updates it on tab switch */
  activeWebContents: null as WebContents | null,
}

export function setSlidesShellWindow(win: BrowserWindow | null): void {
  windowRefs.shellWindow = win
}

/** Shell-registered hook (aggregate/tab mode only): cover the tab strip with a tab's
 *  view during a slideshow without going through HTML fullscreen. Standalone slides
 *  windows have no tab strip and leave this null. */
export const showChrome = {
  setBleed: null as ((wc: WebContents, on: boolean) => void) | null,
  /** the window hosting a tab's WebContentsView when BrowserWindow.fromWebContents
   *  cannot tell (a detached "Open in New Window" / torn-off editor) */
  hostWindow: null as ((wc: WebContents) => BrowserWindow | undefined) | null,
}

export function setSlidesShowBleed(cb: (wc: WebContents, on: boolean) => void): void {
  showChrome.setBleed = cb
}

export function setSlidesHostWindowHook(
  fn: ((wc: WebContents) => BrowserWindow | undefined) | null,
): void {
  showChrome.hostWindow = fn
}

/** the window a tab view lives in: its own BrowserWindow, the shell-registered
 *  detached window, else the shell window */
export function hostWindowFor(wc: WebContents): BrowserWindow | undefined {
  const own = BrowserWindow.fromWebContents(wc) ?? showChrome.hostWindow?.(wc)
  if (own && !own.isDestroyed()) return own
  return windowRefs.shellWindow && !windowRefs.shellWindow.isDestroyed()
    ? windowRefs.shellWindow
    : undefined
}

export function setActiveSlidesWebContents(wc: WebContents | null): void {
  windowRefs.activeWebContents = wc
}

export function dialogParent(): BrowserWindow | undefined {
  // Focused window first: a detached editor window must parent its own dialogs
  // (the shell's tab views live inside the shell window, so tab mode is unchanged)
  return BrowserWindow.getFocusedWindow() ?? windowRefs.shellWindow ?? undefined
}

// ── RenderSlide rebuild helpers ─────────────────────────────────────────

/** Embedded faces by the package they came in, which a deck keeps when it is read again */
const deckFonts = new WeakMap<OpenedPptx['archive'], DeckFonts>()

/** Makes a deck's embedded faces known; before its first layout. */
export function adoptDeckFonts(opened: OpenedPptx, faces: EmbeddedFontFace[]): void {
  if (faces.length) deckFonts.set(opened.archive, deckFontsFrom(faces))
}

export const deckFontsOf = (opened: OpenedPptx | undefined): DeckFonts | undefined =>
  opened && deckFonts.get(opened.archive)

/** Precise system-font metrics (lazily built, shared process-wide; unmatched fonts fall back to
 *  heuristics per run), and those of the decks that bring faces of their own. */
let fontMetrics: FontMetricsProvider | null = null
let deckMetrics = new WeakMap<DeckFonts, FontMetricsProvider>()
export function getFontMetrics(opened?: OpenedPptx): FontMetricsProvider {
  const own = deckFontsOf(opened)
  if (!own) return (fontMetrics ??= createSystemFontMetrics())
  let metrics = deckMetrics.get(own)
  if (!metrics) deckMetrics.set(own, (metrics = createSystemFontMetrics(own)))
  return metrics
}

/** Text has to be measured anew: a face it was measured with is no longer used. */
export function dropFontMetrics(): void {
  fontMetrics = null
  deckMetrics = new WeakMap()
}

/** Drop the cached metrics (and its font registry) after the user font store changes. */
export function resetFontMetrics(): void {
  resetFontRegistry()
  dropFontMetrics()
}

export function buildAllRenderSlides(opened: OpenedPptx, fitWidthPx: number): RenderSlide[] {
  return opened.deck.slides.map((s, i) =>
    buildRenderSlide(s, opened.deck.size, {
      fitWidthPx,
      media: makeMediaResolver(opened, s.path),
      metrics: getFontMetrics(opened),
      slideNo: i + 1,
    }),
  )
}

/** Insertions only change new pages and shifted slide-number fields. Order is cheap
 * metadata; unchanged render trees stay in the renderer, keyed by their part path. */
export function buildSlideUpdate(session: Session, before: string[], changed: number[] = []) {
  const previous = new Map(before.map((path, i) => [path, i]))
  const hasNumber = (el: SlideElement): boolean =>
    el.type === 'group'
      ? el.children.some(hasNumber)
      : !!(el as TextElement).text?.paragraphs.some((p) =>
          p.runs.some((r) => r.field === 'slidenum'),
        )
  const update: SlideUpdate = {
    order: session.opened.deck.slides.map((s) => s.path),
    slides: session.opened.deck.slides.flatMap((s, i) => {
      const oldIndex = previous.get(s.path)
      const renumber =
        oldIndex !== undefined &&
        oldIndex !== i &&
        [...s.elements, ...(s.decorations ?? [])].some(hasNumber)
      return oldIndex === undefined || changed.includes(i) || renumber
        ? [rebuildSlide(session, i)!]
        : []
    }),
  }
  // The transaction just queued this edit. Supply its partial state to other attached
  // windows too; any unrelated edit in the same task still forces a full resync.
  const pending = session.deckBroadcastUpdates
  if (pending?.length) pending[pending.length - 1] = update
  return update
}

/** Office theme-class slot (MsftOfcThm_<slot>_Fill/_Stroke) → schemeClr name. */
const SVG_THEME_SLOTS: Record<string, string> = {
  background1: 'bg1',
  text1: 'tx1',
  background2: 'bg2',
  text2: 'tx2',
  accent1: 'accent1',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
  hyperlink: 'hlink',
  followedhyperlink: 'folHlink',
}

/**
 * Office-exported SVGs carry `.MsftOfcThm_<slot>_Fill/_Stroke` CSS classes whose baked
 * values PowerPoint rewrites to the CURRENT theme's colors at render time (the static
 * value is just the export-time snapshot — probe deck: a bg1-classed blob draws white
 * on a white theme, not its baked blue). Mirror that rewrite before serving the SVG.
 */
export function retintThemedSvg(svg: string, opened: OpenedPptx, slidePath?: string): string {
  const path = slidePath ?? opened.deck.slides[0]?.path
  if (!path) return svg
  let theme
  try {
    const chain = opened.archive.resolveSlideChain(path)
    const themeXml = chain.themePath ? opened.archive.readText(chain.themePath) : null
    if (!themeXml) return svg
    theme = parseTheme(themeXml)
    const masterXml = chain.masterPath ? opened.archive.readText(chain.masterPath) : undefined
    const layoutXml = chain.layoutPath ? opened.archive.readText(chain.layoutPath) : undefined
    theme.clrMap = parseClrMap(
      masterXml ?? undefined,
      layoutXml ?? undefined,
      opened.archive.readText(path) ?? undefined,
    )
  } catch {
    return svg
  }
  return svg.replace(
    /\.MsftOfcThm_(\w+?)_(Fill|Stroke)\w*\s*\{[^}]*\}/g,
    (rule, slot: string, kind: string) => {
      const scheme = SVG_THEME_SLOTS[slot.toLowerCase()]
      const color = scheme ? resolveSchemeColor(scheme, theme) : undefined
      if (!color) return rule
      const prop = kind === 'Stroke' ? 'stroke' : 'fill'
      return rule.replace(new RegExp(`${prop}\\s*:\\s*[^;}]+`, 'g'), `${prop}:${color}`)
    },
  )
}

type MediaSource = {
  opened: WeakRef<OpenedPptx>
  part: WeakRef<Part>
  mediaRef: string
  slidePath?: string
  /** Of a film or a sound */
  mime?: string
}
const mediaSources = new Map<string, MediaSource>()
const mediaUrls = new WeakMap<OpenedPptx, Map<string, string>>()
const mediaCleanup = new FinalizationRegistry<Map<string, string>>((urls) => {
  for (const url of urls.values()) mediaSources.delete(url)
})
const partVersions = new WeakMap<Part, number>()
let nextPartVersion = 0
function partVersion(part: Part | undefined): number {
  if (!part) return 0
  let version = partVersions.get(part)
  if (version === undefined) partVersions.set(part, (version = ++nextPartVersion))
  return version
}

/** Every part of a deck, and of what its history can bring back */
export function sessionParts(session: Session): Set<Part> {
  const snapshots = [
    ...session.undoStack,
    ...session.redoStack,
    ...(session.previewRedo ?? []),
    ...(session.historyBatch ? [session.historyBatch.before] : []),
    ...(session.aiSnapshots?.values() ?? []),
  ]
  const parts = new Set(session.opened.archive.entries.unread())
  for (const snapshot of snapshots) for (const part of snapshot.entries.values()) parts.add(part)
  return parts
}

/** Keep archive and rollback media, including media used by masters, layouts and notes. */
export function pruneMediaSources(session: Session): void {
  const urls = mediaUrls.get(session.opened)
  if (!urls) return
  const retained = sessionParts(session)
  for (const [key, url] of urls) {
    const part = mediaSources.get(url)?.part.deref()
    if (!part || !retained.has(part)) {
      urls.delete(key)
      mediaSources.delete(url)
    }
  }
}

/** The opaque URL a part is served under, always the same for one part (and mime and context). */
function mediaUrl(
  opened: OpenedPptx,
  part: Part,
  mime: string,
  source: Pick<MediaSource, 'mediaRef' | 'slidePath' | 'mime'>,
  context = '',
): string {
  let urls = mediaUrls.get(opened)
  if (!urls) {
    urls = new Map()
    mediaUrls.set(opened, urls)
    mediaCleanup.register(opened, urls)
  }
  const key = `${partVersion(part)}:${mime}:${context}`
  let url = urls.get(key)
  if (!url) {
    url = `genoffice-slide-media://archive/${randomUUID()}?mime=${encodeURIComponent(mime)}`
    urls.set(key, url)
    mediaSources.set(url, { opened: new WeakRef(opened), part: new WeakRef(part), ...source })
  }
  return url
}

/** Resolve opaque media URLs without cloning image bytes across the IPC boundary.
 * Weak references leave archive/history responsible for the lifetime of the bytes.
 * A replacement gets a new URL; undo reuses the original URL and decoded image. */
export function makeMediaResolver(opened: OpenedPptx, slidePath?: string) {
  return (mediaRef: string): string | undefined => {
    const part = opened.archive.entries.part(mediaRef)
    if (!part) return undefined
    let mime: string
    try {
      mime = displayMime(mediaRef, partHead(part))
    } catch {
      // its file cannot be read: the slide is shown without the picture
      return undefined
    }
    let context = ''
    // SVG theme classes depend on the live theme and clrMap, including per-slide overrides.
    if (mime === 'image/svg+xml') {
      const path = slidePath ?? opened.deck.slides[0]?.path
      if (path) {
        const chain = opened.archive.resolveSlideChain(path)
        context = [path, chain.layoutPath, chain.masterPath, chain.themePath]
          .map((p) => `${p}:${partVersion(p ? opened.archive.entries.part(p) : undefined)}`)
          .join('|')
      }
    }
    return mediaUrl(opened, part, mime, { mediaRef, ...(slidePath ? { slidePath } : {}) }, context)
  }
}

/** Where a player gets a film or a sound of the deck; null when the deck has no such part. */
export function playedMediaUrl(opened: OpenedPptx, mediaRef: string, mime: string): string | null {
  const part = opened.archive.entries.part(mediaRef)
  return part ? mediaUrl(opened, part, mime, { mediaRef, mime }) : null
}

export function playedMedia(url: string): { part: Part; mime: string } | null {
  const source = mediaSources.get(url)
  const part = source?.part.deref()
  return part && source?.mime ? { part, mime: source.mime } : null
}

/** Lets so many run at a time; the others wait for their turn. */
function inTurn(most: number): <T>(work: () => Promise<T>) => Promise<T> {
  let running = 0
  const waiting: Array<() => void> = []
  return async (work) => {
    if (running < most) running++
    else await new Promise<void>((resolve) => waiting.push(resolve))
    try {
      return await work()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else running--
    }
  }
}

/** A view asks for all the pictures of its deck at once, and they may be longer than memory */
const pictureRead = inTurn(4)

/** Display-only conversion; the original archive bytes are untouched for PPTX save. */
export async function readSlideMedia(
  url: string,
): Promise<{ body: Uint8Array; mime: string } | null> {
  const source = mediaSources.get(url)
  const opened = source?.opened.deref()
  const part = source?.part.deref()
  if (!source || !opened || !part) return null
  let bytes: Uint8Array
  try {
    bytes = await pictureRead(() => loadPart(part))
  } catch (error) {
    console.warn('[slides] a picture cannot be read:', error)
    return null
  }
  let mime = displayMime(source.mediaRef, bytes)
  let body = bytes
  if (mime === 'image/tiff') {
    const decoded = tiffToPng(bytes)
    if (!decoded) return null
    body = decoded.png
    mime = 'image/png'
  } else if (mime === 'image/svg+xml') {
    const text = Buffer.from(bytes).toString('utf8')
    body = Buffer.from(retintThemedSvg(text, opened, source.slidePath), 'utf8')
  } else if (mime === 'image/jpeg') {
    body = neutralizeJpegOrientation(bytes)
  }
  return { body, mime }
}

/** Rebuild a single page's RenderSlide (sent back to the renderer after an edit). */
export function rebuildSlide(session: Session, slideIndex: number): RenderSlide | null {
  const slide = session.opened.deck.slides[slideIndex]
  if (!slide) return null
  return buildRenderSlide(slide, session.opened.deck.size, {
    fitWidthPx: session.fitWidthPx,
    media: makeMediaResolver(session.opened, slide.path),
    metrics: getFontMetrics(session.opened),
    slideNo: slideIndex + 1,
  })
}

/**
 * Rebuild the RenderSlide after re-parsing the whole page (the model is stale after a chart
 * edit and needs a reparse). Equivalent to materializeSlide then rebuildSlide, but without the
 * structureDirty save logic.
 */
export function rebuildSlideWithReparse(session: Session, slideIndex: number): RenderSlide | null {
  const fresh = materializeSlide(session.opened, slideIndex)
  if (!fresh) return null
  return buildRenderSlide(fresh, session.opened.deck.size, {
    fitWidthPx: session.fitWidthPx,
    media: makeMediaResolver(session.opened, fresh.path),
    metrics: getFontMetrics(session.opened),
    slideNo: slideIndex + 1,
  })
}
