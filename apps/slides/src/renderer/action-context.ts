/**
 * Shared context for action modules extracted from App.tsx.
 *
 * App builds this bundle fresh on every render (`ctxRef.current = {...}`), and
 * exposes each extracted action as a stable `useCallback(() => impl(ctxRef.current, ...))`
 * wrapper, so module functions always see the latest state without stale closures.
 */
import type { NarrationTake } from './narration/use-recording'
import type { ViewRibbon } from './use-view-tools'
import type { PathCmd } from './edit-points'
import type React from 'react'
import type { GroupRenderNode, RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type {
  PageHeaderFooter,
  AnimationItem,
  GetLayoutsResult,
  LinkTargetOp,
  MasterPartItem,
  ObjectActions,
  PasteSlideMode,
  SectionInfo,
} from '../shared/ipc'
import type { BrushFormat } from './format-brush'
import type { InkTool } from './ink'
import type { PathPointMenuRow } from './motion-path-edit'
import type { ContextTab } from './components/context-tabs'
import type { SlidesViewMode } from './components/ribbon-shared'
import type { CustomShow } from './slideshow-utils'
import type { ShowSetup } from './show-auto-advance'
import type { ChartSelection } from './chart-pick'
import type { SmartArtPick } from './smartart-design'
import type { TableCellSelection } from './table-selection'
import type { TableRibbon } from './use-table-tools'
import type { TextRibbon } from './use-text-tools'

type Set<T> = React.Dispatch<React.SetStateAction<T>>

// ── State payload types shared between App useState declarations and the ctx ──

/** Viewport point the caret lands on when editing starts; select: 'word' picks the word there (double-click),
 * `from` selects the text range from `from` to (x, y), and `place` pins to start/end without coordinates. */
export interface EditCaret {
  x?: number
  y?: number
  from?: { x: number; y: number }
  select?: 'word'
  place?: 'start' | 'end'
}

export interface EditingState {
  sourceId: string
  caret?: EditCaret
  groupId?: string
  /** Open with the whole text selected (Enter, F2, WordArt placeholder) */
  selectAll?: boolean
  /** Fresh click-to-type text box: leaving it without typing deletes it (PowerPoint) */
  discardIfEmpty?: boolean
  /** The editor that stood by for this edit and goes on with it (use-standby-editor.ts) */
  session?: number
}

export interface EditingCellState {
  sourceId: string
  row: number
  col: number
  caret?: EditCaret
  selectAll?: boolean
  /** Open with the text gone */
  clear?: boolean
  /** Monotonic edit-session token so async blur commits never close a newer cell edit */
  session?: number
}

export interface SlideShowState {
  startAt: number
  customOrder?: number[]
  rehearse?: boolean
  /** the microphone and the time of each slide are recorded */
  record?: boolean
}

/** Presenter View: like a show, on two displays when there are two */
export type PresenterState = Omit<SlideShowState, 'rehearse' | 'record'>

export type CtxMenuState =
  | { kind: 'element'; x: number; y: number; targetId: string; cell?: { row: number; col: number } }
  | { kind: 'canvas'; x: number; y: number; /** the guide pointed at */ guide?: number }
  /** Inside the text edit overlay; collapsed = caret only (nothing to cut/copy) */
  | { kind: 'text'; x: number; y: number; collapsed: boolean }
  | { kind: 'thumb'; x: number; y: number; index: number }
  /** Blank space of the thumbnail rail / sorter: pos = insertion point, 0..slides.length */
  | { kind: 'gap'; x: number; y: number; pos: number }
  /** Section header; sectionId null = the unsectioned lead group */
  | { kind: 'section'; x: number; y: number; sectionId: string | null }
  /** A point or the line of a motion path in Edit Points */
  | { kind: 'pathPoint'; x: number; y: number; rows: PathPointMenuRow[]; exit: () => void }
  | null

export interface CropTargetState {
  sourceId: string
  /** the entered group the picture is a member of */
  groupId?: string
  /** the picture's own turn and flip: `box` and `fullBox` are upright, in the space its box lies in */
  turn?: { rotationDeg: number; flipH: boolean; flipV: boolean }
  /** takes that upright space to the slide (CSS matrix); absent when it is the slide's */
  matrix?: [number, number, number, number, number, number]
  /** Current (possibly cropped) on-screen box */
  box: { x: number; y: number; w: number; h: number }
  srcRect?: { l: number; t: number; r: number; b: number }
  /** Full original-image extent derived from box + srcRect: the crop frame may
   * expand back out to this box, restoring toward the uncropped original */
  fullBox: { x: number; y: number; w: number; h: number }
  /** Source bitmap for the ghost preview of the original beyond the crop */
  dataUrl?: string
}

/** Edit Points mode on one top-level shape; vertex = index into vertices(shapeToEditablePath(node)) */
export interface EditPointsState {
  sourceId: string
  vertex: number | null
  /** A vertex/control drag is in progress: its release commit would resurrect a deleted vertex */
  dragging?: boolean
}

export interface AnimPainterState {
  /** Slide the animations were copied from (sourceIds are per slide) */
  slideIndex: number
  sourceId: string
  items: AnimationItem[]
  mode: 'once' | 'continuous'
}

export interface CutoutTargetState {
  sourceId: string
  dataUrl: string
}

/** Action Settings open on an object; `groupId` is the top-level group it is a member of */
export interface ActionDialogState {
  sourceId: string
  groupId?: string
  initial: ObjectActions
}

export interface LinkDialogState {
  /** Element to link (element mode); null in run mode */
  sourceId: string | null
  initial: LinkTargetOp | null
  /** Apply to the text-edit selection instead of an element (run-level link) */
  run?: boolean
}

/**
 * Withholding a span from the model. Opened by the context-menu item in its two
 * gestures: a picture/video/audio shape (`sourceId` set, applied through the
 * `setRedaction` op) or a text selection (`run`, applied by marking the editor DOM
 * so the overlay's own commit carries it).
 */
export interface RedactDialogState {
  /** Element to mark (element mode); null in run mode */
  sourceId: string | null
  /** Run-level mark on the saved text-edit selection */
  run: boolean
  /** Starting label: the shape's name, or the text the selection covers */
  seed: string
}

/**
 * Former members of an ungrouped group; Regroup re-creates it from whichever still exist.
 * Keyed by the slide part path, not the index: element ids are only unique within a slide.
 */
export interface UngroupedSet {
  slidePath: string
  sourceIds: string[]
}

export interface HfDialogState {
  /** those of the pages of notes and handouts */
  pages: PageHeaderFooter | null
  footer: string | null
  slideNum: boolean
  date: string | null
}

export interface ChartDataDialogInit {
  kind: string
  title: string
  categories: string[]
  series: Array<{ name: string; values: Array<number | null> }>
}

/** App state bundle passed to every extracted action; refreshed each render. */
export interface ActionCtx {
  // Document
  slides: RenderSlide[]
  setSlides: Set<RenderSlide[]>
  current: number
  setCurrent: Set<number>
  /** Thumbnail rail multi-selection: ascending, always contains current (the anchor shown on the canvas) */
  selectedSlides: number[]
  setSelectedSlides: Set<number[]>
  /** slides[current] */
  slide: RenderSlide | undefined
  path: string | null
  setPath: Set<string | null>
  setDirty: Set<boolean>
  setStatus: Set<string>
  images: Map<string, HTMLImageElement>

  // Selection / editing
  selectedIds: string[]
  setSelectedIds: Set<string[]>
  editing: EditingState | null
  setEditing: Set<EditingState | null>
  editingCell: EditingCellState | null
  setEditingCell: Set<EditingCellState | null>
  tableSelection: TableCellSelection | null
  setTableSelection: Set<TableCellSelection | null>
  /** the series or data point picked inside the selected chart */
  chartPick: ChartSelection | null
  setChartPick: Set<ChartSelection | null>
  /** the item picked inside the selected diagram */
  smartArtPick: SmartArtPick | null
  setSmartArtPick: Set<SmartArtPick | null>
  /** the Text Pane of the SmartArt Design tab is shown beside a selected diagram */
  smartArtPaneOpen: boolean
  setSmartArtPaneOpen: Set<boolean>
  enteredGroupId: string | null
  setEnteredGroupId: Set<string | null>
  enteredGroupNode: GroupRenderNode | null
  selectedNode: RenderNode | null
  ungroupedSets: UngroupedSet[]
  setUngroupedSets: Set<UngroupedSet[]>

  // Clipboard / format painter
  setHasClipboard: Set<boolean>
  hasClipboard: boolean
  canPasteSlide: boolean
  setCanPasteSlide: Set<boolean>
  /** Paste-options floater on the just-pasted slide's thumbnail (PowerPoint-style) */
  pasteFloater: { index: number; mode: PasteSlideMode } | null
  setPasteFloater: Set<{ index: number; mode: PasteSlideMode } | null>
  brushFormat: BrushFormat | null
  setBrushFormat: Set<BrushFormat | null>
  brushMode: 'once' | 'continuous' | null
  setBrushMode: Set<'once' | 'continuous' | null>
  /** Freehand ink tool ('select' = not drawing); Esc drops back to select */
  inkTool: InkTool
  setInkTool: Set<InkTool>
  viewMode: SlidesViewMode

  // Animations / transition
  animations: AnimationItem[]
  setAnimations: Set<AnimationItem[]>
  /** Animation painter: the copied animations of sourceId, armed for one or many targets */
  animPainter: AnimPainterState | null
  setAnimPainter: Set<AnimPainterState | null>
  /** Show/hide the selection pane (Alt+F10) */
  toggleSelectionPane: () => void
  /** Rows picked in the Animation Pane; none while objects on the slide are what is picked */
  selAnims: number[]
  setSelAnims: Set<number[]>
  /** An effect played on the slide: one hovered in a gallery, or one just applied */
  setHoverAnim: Set<{ nonce: number; items: AnimationItem[]; applied?: boolean } | null>
  /** Preview > AutoPreview: an effect plays once when it is applied */
  autoPreview: boolean

  // Show / presenter / rehearse
  slideShow: SlideShowState | null
  setSlideShow: Set<SlideShowState | null>
  presenter: PresenterState | null
  setPresenter: Set<PresenterState | null>
  /** How the show runs: Set Up Show of the file, and what was chosen for this session */
  showSetup: ShowSetup
  setShowSetup: Set<ShowSetup>
  customShows: CustomShow[]
  setCustomShows: Set<CustomShow[]>
  setCustomShowDlgOpen: Set<boolean>
  pendingRehearse: number[] | null
  setPendingRehearse: Set<number[] | null>
  /** A recorded show awaiting "keep it?" */
  pendingRecording: NarrationTake | null
  setPendingRecording: Set<NarrationTake | null>

  // Sections
  sections: SectionInfo[]
  setSections: Set<SectionInfo[]>
  renamingSec: { id: string; value: string } | null
  setRenamingSec: Set<{ id: string; value: string } | null>
  setCollapsedSecs: Set<globalThis.Set<string>>

  // Menus / dialogs / overlays
  ctxMenu: CtxMenuState
  setCtxMenu: Set<CtxMenuState>
  cropTarget: CropTargetState | null
  setCropTarget: Set<CropTargetState | null>
  /** Some overlay (menu, dialog, popover, crop, media, draw mode) owns Escape */
  overlayOpen: boolean
  cutoutTarget: CutoutTargetState | null
  setCutoutTarget: Set<CutoutTargetState | null>
  /** Font…, Paragraph… and Paste Special… for the text picked or being typed */
  textDialogs: Pick<TextRibbon, 'openFont' | 'openParagraph' | 'openPasteSpecial'>
  editPointsTarget: EditPointsState | null
  setEditPointsTarget: Set<EditPointsState | null>
  /** Edit Points commit (box-local px path); preview follows the adjust-handle gesture semantics */
  commitEditPoints: (
    sourceId: string,
    path: { w: number; h: number; cmds: PathCmd[] },
    preview: boolean,
  ) => void
  linkDialog: LinkDialogState | null
  setActionDialog: Set<ActionDialogState | null>
  setLinkDialog: Set<LinkDialogState | null>
  redactDialog: RedactDialogState | null
  setRedactDialog: Set<RedactDialogState | null>
  setHfDialog: Set<HfDialogState | null>
  setChartDataDialogInit: Set<ChartDataDialogInit | null>
  setChartDataDialogOpen: Set<boolean>
  setFindOpen: Set<boolean>
  setPrintDlgOpen: Set<boolean>
  /** Open the AI annotation popover on the current selection (no-op when nothing is selected) */
  openAskPopover: () => void
  zoom: number
  setZoom: Set<number>
  masterItems: MasterPartItem[] | null
  /** slideLayout list of the open deck (null until fetched) */
  layouts: GetLayoutsResult['layouts'] | null
  showRuler: boolean
  toggleRuler: () => void
  /** grid, guides and zoom of the View tab; `gridStep` in slide px, null while nothing snaps to it */
  view: ViewRibbon & { gridStep: number | null }

  // Screen recording
  recorderRef: { current: { rec: MediaRecorder; stream: MediaStream } | null }
  setRecording: Set<boolean>

  // Text-edit flush support
  editingActiveRef: { current: boolean }

  // App-retained helpers (stable or latest-bound in App)
  /** This bundle as it is now, for what goes on after an await */
  latest: () => ActionCtx
  applySlide: (slideIndex: number, updated: RenderSlide) => void
  /** Replace the whole deck from a rebuilt result (an op transaction may touch any slide) */
  applyDeck: (all: RenderSlide[], goTo?: number) => void
  flushNotes: () => Promise<void>
  findNodeCtx: (id: string) => { node: RenderNode; groupId?: string } | null
  groupIdOf: (id: string) => string | undefined
  startEdit: (sourceId: string, caret?: { x: number; y: number }) => void
  /** The text of a diagram: the item under `point` where it stands, or else the Text Pane on it */
  openSmartArtText: (sourceId: string, path?: number[], point?: { x: number; y: number }) => void
  undo: () => Promise<void>
  redo: () => Promise<void>
  onTransform: (
    sourceId: string,
    box: { x: number; y: number; w: number; h: number; rotationDeg: number },
    preview?: boolean,
    groupId?: string,
  ) => Promise<void>
  /** Bring up the tab of what was just inserted; one that is merely picked leaves the tab as it is */
  openContextTab: (tab: ContextTab) => void
  /** The commands for what is picked in a table */
  table: TableRibbon
  /** Open the format-background pane (canvas context menu entry) */
  openBgFormat: () => void
  /** Open the format pane for the selection; 'size' lands on its Size & Properties tab */
  openFormat: (section?: 'size') => void
  /** Open the comments pane with the composer focused */
  newComment: () => void
  /** Open the "Change Shape" gallery popover for a shape (context menu entry) */
  openChangeShape: (targetId: string, x: number, y: number) => void
}
