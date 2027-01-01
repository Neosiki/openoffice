import type { AiPanelPrefs, FontFamilyInfo, ThemeColorPick, ThemePaletteCell } from '@genoffice/ui'
import type { DocumentPasswordStatus } from '@genoffice/electron-utils/document-password'
import type { PrintLayoutBridge } from '@genoffice/electron-utils/print-layout-bridge'
import type { SlidesAiFonts } from '@genoffice/ui/slides-ai-fonts'
/**
 * slides main-process <-> renderer IPC contract (Phase 3: open/save/edit, AI not included yet).
 *
 * Architecture: pptx parsing/saving needs node:crypto/Buffer and can only run in the main
 * process (Node). The main process holds the parsed deck (with originalXml/archive) and sends
 * the renderer only plain-data RenderSlide (built by pptx-render, no Node dependency); the
 * renderer sends edit intents (text/geometry changes) back to the main process, which applies
 * them to the model and rebuilds the RenderSlide.
 */
import type { RenderSlide, ShapeRenderNode, TextLine } from '@genoffice/pptx-render'
import type { InkPartOp, InkStrokeOp } from './ink-ops'
import type { PrintLayout } from './print-html'
import type { SlideTemplatePreviewRole } from '@genoffice/pipelines/slides/templates'
import type {
  PictureFormatPatch,
  ArrowEnd,
  CustGeomPathCmd,
  HandoutSetup,
  MediaPlayback,
  MediaStart,
  NotesPageFrames,
  NotesPageText,
  PageHeaderFooter,
  PageMasterKind,
  PageMasterPlaceholder,
  DeckComparison,
  SlideComment,
  SlideFacts,
  SectionInfo,
  TableBorderPreset,
} from '@genoffice/pptx-engine'
import type { Model3dView } from '@genoffice/pptx-engine/model3d-view'
import type { AnimPresetKind } from '@genoffice/pptx-engine/anim-presets'
import type {
  SlideTransitionKind,
  SlideTransitionVariant,
} from '@genoffice/pptx-engine/transition-kinds'
import type { FontSizeStep } from '@genoffice/pptx-ops/font-size'
import type { LayoutSkeleton } from '../renderer/ai/layout-skeleton'
import type { AiSettings, AiStreamChunk, AiStreamRequest } from '@genoffice/ai-provider'
import type { AiToolCapabilities } from '@genoffice/ai-search'
import type { TemplateSelection, TemplateSelectionInput } from './template-selection'
import type { SubscriptionApi } from './subscription-api'

import type {
  EditRun,
  EditParagraph,
  ScriptBoxOp,
  ScriptStylePatch,
  ScriptEditOp,
  ApplyEditScriptOp,
  ActionTargetOp,
  LinkTargetOp,
  SlidePick,
} from '@genoffice/pptx-ops'

// edit payload types moved to the op package; re-exported so IPC consumers keep one import site
export type { InkPartOp, InkStrokeOp }

export type {
  EditRun,
  EditParagraph,
  ScriptBoxOp,
  ScriptStylePatch,
  ScriptEditOp,
  ApplyEditScriptOp,
  ActionTargetOp,
  LinkTargetOp,
}

export type {
  HandoutSetup,
  MediaPlayback,
  MediaStart,
  NotesPageFrames,
  NotesPageText,
  PageHeaderFooter,
  PageMasterKind,
  PageMasterPlaceholder,
  SectionInfo,
  SlideComment,
} from '@genoffice/pptx-engine'

// Canonical definitions of AI-related types live in @genoffice/ai-provider / @genoffice/agent-core (shared with docs)
export type {
  AiProviderConfig,
  AiProviderId,
  AiProviderMeta,
  AiSettings,
  AiStreamChunk,
  AiStreamRequest,
} from '@genoffice/ai-provider'
export type { AiToolCapabilities, AiToolCapability } from '@genoffice/ai-search'
export type {
  TemplateSelection,
  TemplateSelectionInput,
  TemplateSelectionKind,
} from './template-selection'
export { AI_PROVIDERS } from '@genoffice/ai-provider/browser'
export type { AgentToolCall, AgentToolDef } from '@genoffice/agent-core'

export type UiTheme = 'light' | 'dark' | 'system'

/** shell-wide AutoSave default; updatedAt is 0 until the user has ever set it */
export interface AutoSaveDefault {
  on: boolean
  updatedAt: number
}

export interface SetEffectsOp {
  slideIndex: number
  sourceId: string
  effects: SetEffectsPatch
  /** every object to change, as one undo step; without it, `sourceId` alone */
  targets?: ElementTarget[]
}

/** What Text Effects changes: those of the letters are written to every run, a warp and what
 *  makes the text a body in space to the text as a whole. null takes an effect off. */
export type TextEffectsPatch = Pick<
  SetEffectsPatch,
  'shadow' | 'glow' | 'reflection' | 'camera' | 'bevel' | 'extrusion'
> & { warp?: { prst: string; adj?: Record<string, number> } | null }

/** A file with a 3D model in it, as picked */
export interface PickedModel3d {
  name: string
  kind: 'glb' | 'fbx' | 'obj' | '3mf' | 'ply' | 'stl'
  bytes: Uint8Array
  /** The square a new model's field of view spans in this deck, EMU */
  viewport: number
}

export interface AddModel3dOp {
  slideIndex: number
  /** glTF binary */
  bytes: Uint8Array
  name: string
  /** What the editor drew of it, and the frame that holds it, EMU; placed in the middle */
  posterBase64: string
  frame: { cx: number; cy: number }
  viewport: number
  fitWidthPx: number
}

/** How a 3D model is seen now, EMU */
export interface Model3dState {
  view: Model3dView
  frame: { x: number; y: number; cx: number; cy: number }
  slideWidth: number
  /** The viewport a new model would have here */
  newViewport: number
}

export interface SetModel3dViewOp {
  slideIndex: number
  sourceId: string
  rot: Model3dView['rot']
  camera: Model3dView['camera']
  viewport: Model3dView['viewport']
  frame: Model3dState['frame']
  posterBase64: string
  /** Belongs to the change before it: one step to undo */
  sameStep?: boolean
}

export interface ScreenSourceInfo {
  id: string
  name: string
  kind: 'screen' | 'window'
  /** A small picture of it as a data URL; empty when the OS gave none */
  thumbnail: string
}

export interface SetTextEffectsOp {
  slideIndex: number
  /** every shape to change, as one undo step */
  targets: ElementTarget[]
  effects?: TextEffectsPatch
  /** the line around the letters; what is left out stays, null takes it off */
  outline?: { color?: string; widthEmu?: number } | null
}

/** Effects patch for setEffects (mirrors pptx-engine's EffectsPatch): null clears an
 * effect, undefined leaves it untouched. Distances/radii in EMU (12700 per pt),
 * colors #RRGGBB or #RRGGBBAA. */
export interface SetEffectsPatch {
  /** inner = <a:innerShdw>; sx/sy/kxDeg/kyDeg/algn are the outerShdw perspective attributes */
  shadow?: {
    color: string
    blurRad: number
    dist: number
    dirDeg: number
    inner?: boolean
    sx?: number
    sy?: number
    kxDeg?: number
    kyDeg?: number
    algn?: string
    /** black written by name, as PowerPoint's shadow gallery does */
    blackAsPreset?: boolean
    /** outer shadow that turns with the shape (PowerPoint's presets); left out, it does not */
    rotWithShape?: boolean
  } | null
  /** `scheme` names the theme colour (accent1…) `color` is, written with PowerPoint's saturation */
  glow?: { color: string; radius: number; scheme?: string } | null
  /** startA/endPos/endA as 0..1 fractions, blurRad/dist in EMU; endA is 0.003 when left out */
  reflection?: {
    blurRad: number
    startA: number
    endPos: number
    dist: number
    endA?: number
  } | null
  softEdge?: number | null
  /** 3-D rotation: <a:camera prst>, rot in 60,000ths of a degree; null is the flat camera */
  camera?: {
    prst: string
    rot?: { lat: number; lon: number; rev: number }
    /** field of view, 60,000ths of a degree */
    fov?: number
  } | null
  /** null puts back the three-point rig a scene starts with */
  lightRig?: { rig: string; dir?: string; rot?: { lat: number; lon: number; rev: number } } | null
  /** Top bevel <a:bevelT>: preset name, width and height in EMU */
  bevel?: { prst: string; w?: number; h?: number } | null
  /** Bottom bevel <a:bevelB> */
  bevelBottom?: { prst: string; w?: number; h?: number } | null
  material?: string | null
  /** Depth <a:sp3d extrusionH> (EMU) */
  extrusion?: number | null
  /** a width of 0 writes the contour colour alone */
  contour?: { w: number; color: string } | null
}

export interface OpenResult {
  path: string
  slides: RenderSlide[]
  /** Slide page size in EMU */
  size: { cx: number; cy: number }
  /** Theme body default font (fallback shown in the font box when the selection has no text element) */
  defaultFont?: string
  /** the untitled deck was converted from a legacy .ppt: the tab says so once */
  importedFrom?: string
  /** true when the deck was opened with an open-password (keeps version timeline in memory only) */
  encrypted?: boolean
}

export type OpenFailureReason =
  /** over the package limits, or more than one buffer can hold */
  | 'too-large'
  /** not a readable .pptx package */
  | 'damaged'
  | 'missing'
  /** in use by another program, or no permission to read it */
  | 'blocked'
  /** the password was not entered, or the format is not one we read (a dialog said so) */
  | 'declined'

/** The queued file did not open: the tab says why instead of showing a blank deck under its name. */
export interface OpenFailure {
  failed: true
  name: string
  sizeBytes: number | null
  reason: OpenFailureReason
}

// ---- Chat attachments (local files fed to the agent via tools; structure copied from apps/docs) ----

/** Image attachment extensions: no text extraction; read as base64 on send and passed to the model as multimodal images with the user message */
export const ATTACHMENT_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

export interface AttachmentMeta {
  /** Absolute local path; files never leave this machine */
  path: string
  name: string
  /** Lowercase extension, without the dot */
  ext: string
  sizeBytes: number
}

export interface AttachmentAddResult {
  accepted: AttachmentMeta[]
  /** Per-file rejection reason (too large / unsupported type / unreadable) */
  rejected: string[]
}

export interface AttachmentReadResult {
  ok: boolean
  error?: string
  name?: string
  /** Total character count of the extracted text */
  totalChars?: number
  /** The requested slice */
  text?: string
  offset?: number
}

/** Image attachment raw-byte read (multimodal input, slides:files-read-image) */
export interface AttachmentImageResult {
  ok: boolean
  /** raw base64 (without the data: prefix) */
  base64?: string
  mime?: string
  error?: string
}

/** Attachment bridge (window.desktop): same names/signatures as docs' DesktopApi attachment subset, so files-skill can be copied wholesale */
export interface DesktopFilesApi {
  /** Multi-select attachment file dialog */
  pickAttachments(): Promise<AttachmentAddResult | null>
  /** Validate dragged-in paths and return attachment metadata */
  addAttachmentPaths(paths: string[]): Promise<AttachmentAddResult>
  /** Save a clipboard-pasted image (no local path) to a temp file and add it as an attachment */
  addPastedImage(data: ArrayBuffer, ext: string): Promise<AttachmentAddResult>
  /** Read one slice of an attachment's extracted text */
  readAttachment(path: string, offset: number, maxChars: number): Promise<AttachmentReadResult>
  /** Read an image attachment as base64 for multimodal (≤5MB) */
  readAttachmentImage(path: string): Promise<AttachmentImageResult>
  /** Absolute path of a File dropped on the window (Electron webUtils) */
  getPathForFile(file: File): string
}

/** A raw op transaction from the AI batch surface (ops are validated by the registry; coordinates are document-space EMU). */
export interface ApplyTxnOp {
  ops: unknown[]
  /** atomic (default): all-or-nothing. per_op: independent, failures skip. */
  isolation?: 'atomic' | 'per_op'
  /** Validate and return the plan without touching the deck. */
  dryRun?: boolean
}

export interface ApplyTxnResult {
  applied: boolean
  dryRun?: boolean
  /** dry-run: one line per validated op */
  plan?: string[]
  failures?: Array<{ index: number; error: string }>
  /** compact journal echo: op name, target, ids minted by additive ops */
  records?: Array<{ op: string; target?: string; created?: string[] }>
  /** full deck after a mutation (a transaction may touch any slide) */
  slides?: RenderSlide[]
}

/** The whole edit script as one atomic transaction (surface px; the main-process shim converts). */
/**
 * A run that ended without a usable reply. These never reach the chat history —
 * agent-core rolls a failed turn out of the model context, so storing it there
 * would feed it back on the next reopen. This lands in a separate log instead,
 * which is the only trace left of a model that loops or a stream that dies.
 */
export interface AiRunFailure {
  kind: 'error' | 'stopped'
  /** What was sent to the model, so the log alone explains what triggered it */
  instruction: string
  /** Whatever the model had streamed before it ended (truncated by the main process) */
  streamed: string
  error?: string
  tools?: string[]
  durationMs?: number
}

/**
 * Text edit intent (run-level rich text): replace the element's text by paragraph/run structure.
 * The editor preserves each run's independent formatting (no longer flattens the whole box to one format).
 */
export interface EditTextOp {
  slideIndex: number
  sourceId: string
  paragraphs: EditParagraph[]
  /** In-group editing: sourceId is a direct child of that group */
  groupId?: string
}

/**
 * Change font/size directly on a selected element (not in text-editing mode): applies to all of
 * the element's text runs (text/shape/table; like changing font on a selected shape in PowerPoint).
 */
/** One object an edit reaches: top-level, or a member, at any depth, of the top-level group named */
export interface ElementTarget {
  sourceId: string
  groupId?: string
}

export interface SetElementFontOp {
  slideIndex: number
  sourceIds: string[]
  fontFamily?: string
  fontSizePt?: number
  /** Grow/shrink every run relative to its own size (keyboard ⇧⌘>/⇧⌘< and ⌘]/⌘[); exclusive with fontSizePt */
  fontSizeStep?: FontSizeStep
  /** Bold/italic/underline/strike toggles (apply to all runs; selected shapes change directly without entering edit mode) */
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  /** Font color #RRGGBB */
  color?: string
  /** A color of the theme, which the text follows; sent without `color` */
  colorScheme?: ThemeColorPick
  /** Text highlight #RRGGBB; null removes it */
  highlight?: string | null
  /** Character casing; 'none' overrides an inherited one */
  cap?: 'none' | 'small' | 'all'
  /** Character spacing in points; null or 0 = normal */
  letterSpacingPt?: number | null
  /** kerning threshold in points; 0 turns kerning off */
  kernPt?: number
  /** Underline style (a:rPr u value) and colour (null = the text's own) */
  underlineStyle?: string
  underlineColor?: string | null
  strikeStyle?: 'sngStrike' | 'dblStrike'
  /** Superscript / subscript offset in percent (0 = neither) */
  baselinePct?: number
  /** The face of one kind of script (a:latin, a:ea, a:cs), leaving the others; `fontFamily` sets all */
  latinFontFamily?: string
  eaFontFamily?: string
  csFontFamily?: string
  /** members of selected groups, changed in the same undo step as `sourceIds` */
  members?: Array<Required<ElementTarget>>
  /** a single table in sourceIds: only these cells */
  cells?: Array<{ row: number; col: number }>
  /** In-group editing: all sourceIds are direct children of that group */
  groupId?: string
  /** the one item of a real diagram the pick is for; every item when left out */
  smartArtNode?: number[]
}

/** Review > Language: marks text as being in a language (a:rPr lang) */
export interface SetTextLanguageOp {
  /** a tag as PowerPoint writes it, e.g. ko-KR */
  lang: string
  /** left out: every slide */
  slideIndex?: number
  /** objects of that slide, group members included; left out: all of them */
  sourceIds?: string[]
}

/**
 * Change paragraph format on a selected element (bullet/line spacing/paragraph spacing/align):
 * applies to all of the element's paragraphs (text/shape/table; like clicking bullets on a
 * selected shape in PowerPoint).
 */
export interface SetElementParagraphFormatOp {
  slideIndex: number
  sourceIds: string[]
  /** members of selected groups, changed in the same undo step as `sourceIds` */
  members?: Array<Required<ElementTarget>>
  /** a single table in sourceIds: only these cells */
  cells?: Array<{ row: number; col: number }>
  /** 'char' bullet dot / 'number' numbered / 'blip' picture / 'none' explicitly none */
  bullet?: 'char' | 'number' | 'blip' | 'none'
  /** Custom bullet character (with bullet: 'char'; defaults to '•') */
  bulletChar?: string
  /** <a:buFont> paired with the character (gallery presets carry Wingdings/Courier codes) */
  bulletFont?: string
  /** buAutoNum scheme (ST_TextAutonumberScheme) with bullet: 'number'; alone it re-schemes numbered paragraphs */
  numType?: string
  /** First number of the sequence; alone it only touches numbered paragraphs */
  startAt?: number
  /** Picture bullet source (with bullet: 'blip'); landed as a media part + slide rel */
  bulletImage?: { base64: string; ext: string }
  /** Bullet hanging indent (EMU); alone it adjusts existing bullets' indent */
  bulletHangEmu?: number
  /** Bullet size (% of text size, 100 = same); alone it only touches bulleted paragraphs */
  bulletSizePct?: number
  /** Bullet color (#RRGGBB); alone it only touches bulleted paragraphs */
  bulletColor?: string
  /** Line spacing (%, 100 = single) */
  lineSpacingPct?: number
  /** Exact line spacing (pt); the left margin and the first line's indent (EMU) */
  lineSpacingPt?: number
  marLEmu?: number
  indentEmu?: number
  /** Space before / after (pt) */
  spaceBeforePt?: number
  spaceAfterPt?: number
  /** 'dist': justified to the last line too, letter by letter */
  align?: 'left' | 'center' | 'right' | 'justify' | 'dist'
  /** Paragraph base direction (false = explicit LTR) */
  rtl?: boolean
  /** Paragraph > Asian Typography: line-start and line-end rules, breaks inside a word, marks hung past the edge */
  eaLnBrk?: boolean
  latinLnBrk?: boolean
  hangingPunct?: boolean
  /** Indent level increment/decrement (multi-level lists; applies to all paragraphs) */
  indentDelta?: 1 | -1
  /** In-group editing: all sourceIds are direct children of that group */
  groupId?: string
  /** the one item of a real diagram the pick is for; every item when left out */
  smartArtNode?: number[]
}

/** Home > Replace > Replace Fonts: one font of the deck swapped for another, everywhere */
export interface ReplaceFontOp {
  from: string
  to: string
  fitWidthPx: number
}

/** Whole-picture opacity (0..1; 1 = opaque, clears the marker). */
export interface EditPictureOpacityOp {
  slideIndex: number
  sourceId: string
  opacity: number
}

/** Slide size (EMU; 16:9=12192000×6858000, 4:3=9144000×6858000). */
export interface SetSlideSizeOp {
  cx: number
  cy: number
}

/** Switch the layout of an existing page; omitted layoutPath = reset layout (placeholder geometry restored). */
export interface SetSlideLayoutOp {
  slideIndex: number
  layoutPath?: string
}

// ── Master edit view (exception to the fidelity rule: only user-modified layout/master parts are written back) ──

export interface MasterPartItem {
  /** Path inside the zip, e.g. ppt/slideMasters/slideMaster1.xml */
  partPath: string
  kind: 'master' | 'layout'
  /** <p:cSld name> (layouts commonly "Title Slide" etc.) */
  name: string
  slide: RenderSlide
}

/** Which master is open: that of the slides with its layouts, or of the pages of notes or handouts */
export type MasterViewKind = 'slide' | PageMasterKind

export interface MasterEnterResult {
  view: MasterViewKind
  /** the item being edited */
  open: number
  /** master first, its layouts after; on entry the main process has already set items[0] as the edit target */
  items: MasterPartItem[]
}

export interface MasterEditTextOp {
  sourceId: string
  paragraphs: EditParagraph[]
}

export interface MasterEditTransformOp {
  sourceId: string
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  rotationDeg: number
  fitWidthPx: number
  preview?: boolean
}

export interface MasterEditFillOp {
  sourceId: string
  fill: FillSpec
}

export interface MasterEditStrokeOp {
  sourceId: string
  stroke: StrokeEdit | null
}

export interface MasterDeleteElementOp {
  sourceIds: string[]
}

/** The arrow keys on the part being edited; `nudge` names the key */
export interface MasterNudgeOp {
  items: MasterEditTransformOp[]
  nudge: string
}

/** Show or hide a placeholder of the notes or handout master */
export interface MasterSetPlaceholderOp {
  placeholder: PageMasterPlaceholder
  visible: boolean
}

/** Notes pages: where the notes master puts the slide and the notes, and the other texts of each */
export interface NotesPages {
  frames: NotesPageFrames
  /** false when the deck has no notes master and the frames are PowerPoint's own */
  fromMaster: boolean
  texts: NotesPageText[][]
}

/** The header, date, footer and page number of each page of handouts */
export interface HandoutPages {
  page: { cx: number; cy: number }
  texts: NotesPageText[][]
}

/** Find/replace: matches within runs across pages; firstOnly+elementId used by "Replace" for the current hit. */
export interface FindReplaceOp {
  find: string
  replace: string
  matchCase?: boolean
  firstOnly?: boolean
  slideIndex?: number
  elementId?: string
}

/**
 * Special value 'textbox' = plain text box; anything else is any OOXML preset geometry name
 * (rect/roundRect/ellipse/triangle/star5/rightArrow/chevron…).
 */
export type InsertKind = 'textbox' | (string & {})

/** Add-element intent: pixel coordinates (relative to the fitWidth viewport); the main process converts back to EMU. */
export interface InsertEquationOp {
  slideIndex: number
  latex: string
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
}

/** One equation in the text of an object: of a member of a group, or of a cell of a table */
export interface EquationRef extends ElementTarget {
  slideIndex: number
  cell?: { row: number; col: number }
  para: number
  run: number
}

/** What the Insert tab draws: an empty shape, line or text box, in the look the deck gives a new one */
export interface InsertObjectOp {
  slideIndex: number
  kind: InsertKind
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
  /** What the gallery calls the shape; its name on the slide is this and a number */
  name?: string
  flipH?: boolean
  flipV?: boolean
  /** A text box: lines break at the width it was drawn to, or it widens with what is typed */
  wrap?: 'square' | 'none'
}

/** The same, onto the master or layout being edited */
export type MasterInsertObjectOp = Omit<InsertObjectOp, 'slideIndex'>

export interface AddElementOp {
  slideIndex: number
  kind: InsertKind
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
  /** Initial text (split into paragraphs by \n; mutually exclusive with paragraphs) */
  text?: string
  /** Rich-text paragraphs (takes precedence over text) */
  paragraphs?: EditParagraph[]
  /** Shape solid fill #RRGGBB */
  fillColor?: string
  /** Shape stroke (solid color + point width) */
  stroke?: { color: string; widthPt: number }
  /** Text body wrap / autofit (click-to-type text boxes); absent = wrap="square", no autofit */
  bodyPr?: { wrap?: 'square' | 'none'; autoFit?: 'shrink' | 'resize' }
}

export interface DeleteElementOp {
  slideIndex: number
  sourceId: string
}

/** Delete a whole selection as one undo step; ids missing from the slide are skipped. */
export interface DeleteElementsOp {
  slideIndex: number
  sourceIds: string[]
}

/** Mirror an element across its own axis (a:xfrm flipH/flipV); toggles the current value. */
export interface FlipElementOp {
  slideIndex: number
  sourceIds: string[]
  axis: 'h' | 'v'
  /** In-group editing: sourceIds are direct children of that group */
  groupId?: string
}

/** Fill edit: solid color value #RRGGBB or 'none'. */
/** Gradient fill (UI two colors + direction; radial=radial) */
export interface GradientFillSpec {
  gradient: {
    from: string
    to: string
    /** Full stop list (overrides from/to when present); colors may carry #RRGGBBAA alpha */
    stops?: Array<{ pos: number; color: string }>
    angleDeg?: number
    /** Legacy alias for path: 'circle' */
    radial?: boolean
    /** Path gradient kind (PPT: radial/rectangular/path); linear when absent */
    path?: 'circle' | 'rect' | 'shape'
    /** Path gradient focus point (0..1 fractions; default center 0.5/0.5) */
    center?: { x: number; y: number }
  }
}

/** A color of the theme, which the fill follows; `hex` is the shade it shows */
export type SchemeFillSpec = ThemeColorPick & { hex: string }

/**
 * A pattern (ST_PresetPatternVal) and its two colors, #RRGGBB or one of the theme. A color left
 * out stays what it is; a fill that was no pattern starts with the ones PowerPoint starts with
 */
export interface PatternFillSpec {
  pattern: string
  fg?: string | ThemeColorPick
  bg?: string | ThemeColorPick
}

/**
 * 'none' | #RRGGBB(AA, optional alpha) | gradient | pattern | color of the theme | another transparency
 * (alpha 0 to 1) for the solid fill there is, which stays the theme's when it was
 */
export type FillSpec =
  string | GradientFillSpec | SchemeFillSpec | PatternFillSpec | { alpha: number }

export interface EditFillOp {
  slideIndex: number
  sourceId: string
  fill: FillSpec
  /** In-group editing: sourceId is a direct child of that group */
  groupId?: string
  /** the one item of a real diagram the pick is for; every item when left out */
  smartArtNode?: number[]
}

/**
 * Picture/texture fill: the main process shows the system image picker once and
 * applies the pick to every target (one media part, one rel per slide).
 * mode 'tile' = texture-style repeat at natural size, 'stretch' = fit bounds.
 */
export interface EditFillImageOp {
  slideIndex: number
  targets: Array<{ sourceId: string; groupId?: string }>
  mode: 'stretch' | 'tile'
  /** Inline image bytes (bundled texture presets); when set, no picker dialog is shown */
  source?: { base64: string; ext: string }
}

/** What to change of a line. What is left out stays as the file has it, a theme colour too. */
export interface StrokeEdit {
  /** #RRGGBB, or #RRGGBBAA for a line one can see through */
  color?: string
  /** A color of the theme, which the line follows; `color` with it says only the transparency */
  colorScheme?: ThemeColorPick
  /** Another transparency (alpha 0 to 1) for the color there is, which stays the theme's when it was */
  alpha?: number
  widthPt?: number
  /** OOXML prstDash preset; 'solid' clears it */
  dash?: string
  cap?: 'flat' | 'rnd' | 'sq'
  join?: 'round' | 'bevel' | 'miter'
  compound?: 'sng' | 'dbl' | 'thickThin' | 'thinThick' | 'tri'
  /** Turns the line into a gradient line (color then only feeds fallbacks) */
  gradient?: { stops: Array<{ pos: number; color: string }>; angleDeg: number }
  /** Arrowheads where the line starts and where it ends; type 'none' takes one off */
  headEnd?: ArrowEnd
  tailEnd?: ArrowEnd
}

export interface EditStrokeOp {
  slideIndex: number
  sourceId: string
  /** null = no line */
  stroke: StrokeEdit | null
  /** In-group editing: sourceId is a direct child of that group */
  groupId?: string
  /** the one item of a real diagram the pick is for; every item when left out */
  smartArtNode?: number[]
}

/**
 * Page background edit; slideIndex=-1 applies to all pages.
 * - solid/gradient: explicit fill
 * - image: pick=true opens the system picker; pick=false reuses the current
 *   image background of sourceSlideIndex (e.g. "apply to all" after picking)
 * - reset: drop the slide's own <p:bg> (falls back to layout/master)
 * - hideGraphics: toggle <p:sld showMasterSp> (hide master/layout decorations)
 */
export type EditBackgroundOp = {
  slideIndex: number
  fitWidthPx: number
} & (
  | { kind: 'solid'; color: string; scheme?: ThemeColorPick }
  | { kind: 'gradient'; from: string; to: string; angleDeg?: number; radial?: boolean }
  | ({ kind: 'pattern' } & PatternFillSpec)
  | { kind: 'image'; mode: 'stretch' | 'tile'; pick?: boolean; sourceSlideIndex?: number }
  | { kind: 'reset' }
  | { kind: 'hideGraphics'; hidden: boolean }
)

/** Copy the selected elements to the in-app clipboard (any type, including tables/charts/groups). */
export interface CopyElementsOp {
  slideIndex: number
  sourceIds: string[]
  /** Renderer-generated token tying a delayed PNG export to this copy. */
  clipboardToken?: string
  /** The copy backs a cut: the originals are being removed, so pasting back onto the source page lands in place. */
  cut?: boolean
}

/** Paste clipboard elements onto the given page (pastes land at the source position; occupied spots cascade the offset). */
export interface PasteElementsOp {
  slideIndex: number
  fitWidthPx: number
}

/** Duplicate elements in place (⌘D / Option+drag copy): bypasses the app clipboard; the caller supplies the offset. */
export interface DuplicateElementsOp {
  slideIndex: number
  sourceIds: string[]
  dxPx: number
  dyPx: number
  fitWidthPx: number
}

/**
 * Freehand ink stroke commit: one transparent PNG picture element per stroke. The pixel box is
 * the stroke's bounding box relative to the fitWidth viewport; payload is the editor's vector
 * points as JSON (written into cNvPr descr, erasable after reopening).
 */
export interface AddInkOp {
  slideIndex: number
  /** base64 of the transparent PNG (without the data: prefix) */
  base64: string
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
  payload: string
}

/** One side of Action Settings as the dialog shows it. */
export interface ActionInfo {
  /** null: None, or an action that is kept but not followed (see `other`) */
  link: ActionTargetOp | null
  /** the ppaction:// of an action the app keeps but does not follow (a program, a macro…) */
  other?: string
  /** the sound's name; `rId` finds its WAV for the show */
  sound?: { name: string; rId: string }
  highlight?: boolean
}

/** A file picked for Hyperlink to: Other File… / Other PowerPoint Presentation… */
export interface ActionFilePick {
  /** the file: URL the link is written with */
  target: string
  name: string
  /** a presentation's slide titles, in order; absent when the app could not read it */
  slides?: string[]
  /** each slide's id in that presentation, beside `slides` */
  slideIds?: number[]
}

/** The words of the prompts the main process puts up before it opens a linked file */
export interface ActionFileLabels {
  /** `{name}` is the file's name */
  ask: string
  warn: string
  open: string
  cancel: string
  missing: string
  blocked: string
}

export interface ObjectActions {
  click?: ActionInfo
  hover?: ActionInfo
}

export interface ActionOp {
  link: ActionTargetOp | null
  /** a WAV picked for this action, or `keep` for the sound it has */
  sound?: { name: string; wavBase64: string } | 'keep'
  highlight?: boolean
}

/** A side left out is not touched; null removes it. */
export interface SetActionsOp {
  slideIndex: number
  sourceId: string
  /** the top-level group `sourceId` is a member of */
  groupId?: string
  click?: ActionOp | null
  hover?: ActionOp | null
}

/** The actions of one object of a slide, for the show */
export interface SlideActions extends ObjectActions {
  sourceId: string
}

/** Ink kept from a slide show; the ink objects of one slide go on in the order listed. */
export interface AddInkToSlidesOp {
  fitWidthPx: number
  slides: Array<{ slideIndex: number; ink: InkPartOp }>
}

/** Ink strokes swapped for what an eraser left of them, as one undo step. */
export interface ReplaceInkOp {
  slideIndex: number
  remove: string[]
  add: Array<Omit<AddInkOp, 'slideIndex' | 'fitWidthPx'>>
  /** what is left of InkML ink */
  strokes?: InkStrokeOp[]
  fitWidthPx: number
}

/** Insert a table: pixel box + row/column counts; the main process converts back to EMU. */
export interface AddTableOp {
  slideIndex: number
  rows: number
  cols: number
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  /** Fixed per-row height (EMU); when set the frame is rows x this tall and hPx is ignored */
  rowHeightEmu?: number
  fitWidthPx: number
}

/**
 * Apply a theme (Design tab theme gallery): rewrite the color/font scheme in the package's
 * theme*.xml (scheme-referenced colors follow), and remap the deck's explicit colors wholesale
 * to the new theme palette; the main process reparses and sends back the full RenderSlide set.
 */
export interface ApplyThemeOp {
  /** Theme name (written into clrScheme name) */
  name: string
  /** dk1/lt1/dk2/lt2/accent1..6/hlink/folHlink -> #RRGGBB */
  colors: Record<string, string>
  majorFont?: string
  minorFont?: string
  fitWidthPx: number
}

/** Design > Colors: the colors of the theme alone, fonts and layouts as they are */
export interface SetThemeColorsOp {
  name: string
  /** dk1/lt1/dk2/lt2/accent1..6/hlink/folHlink -> RRGGBB */
  colors: Record<string, string>
  fitWidthPx: number
}

export type TransitionKind = SlideTransitionKind

/** The choice a transition is set to (Transitions > Effect Options). */
export type TransitionVariant = SlideTransitionVariant

/** Everything the Transitions tab reads about one slide's transition. */
export interface TransitionInfo {
  kind: TransitionKind
  /** null when the kind has no choices, or the file has one the app does not list */
  variant: TransitionVariant | null
  /** ms; null when the file leaves it to the effect */
  durationMs: number | null
  advanceOnClick: boolean
  advanceMs: number | null
  /** the sound the slide change starts; left out, none */
  sound?: TransitionSound
}

/** Transitions > Sound: a WAV kept in the deck, or PowerPoint's Stop Previous Sound. */
export type TransitionSound =
  { kind: 'none' } | { kind: 'stop' } | { kind: 'file'; name: string; loop: boolean }

export interface SetTransitionSoundOp {
  slideIndex: number
  /** left out when only `loop` changes */
  sound?: 'none' | 'stop' | { name: string; wavBase64: string }
  /** Loop Until Next Sound, on the sound the slide has */
  loop?: boolean
}

/** What the show needs to enter a slide and to leave it. */
export interface ShowTiming {
  advanceMs: number | null
  /** false when the slide's "On Mouse Click" is off */
  advanceOnClick: boolean
  /** the transition into the slide, with the direction and the length it is set to */
  transition: Pick<TransitionInfo, 'kind' | 'variant' | 'durationMs'>
  /** the sound the slide change starts or stops; left out, none */
  sound?: TransitionSound
  /** Ids of the objects, group members included, a Play, Pause or Stop in the slide's timing names */
  mediaCallIds?: string[]
  /** Ids of the sounds recorded as the slide's narration, which play without their picture */
  narrationIds?: string[]
  /** Ids of the media not on screen while they are not playing, the narration among them */
  hiddenMediaIds?: string[]
}

/** A piece of the video being exported; `position` is of the whole file. */
export interface VideoFileWrite {
  id: number
  data: Uint8Array
  position: number
}

/** What a recorded show leaves on each slide it was spoken on. */
export interface SaveRecordingOp {
  slides: Array<{ slideIndex: number; wavBase64: string; durationMs: number; advanceMs: number }>
}

/** A video or a sound as a player takes it. */
export interface MediaData {
  kind: 'video' | 'audio'
  /** where the player finds it: an address of the app's own, or an external link as it is */
  dataUrl: string
  playback: MediaPlayback
}

/** What the Playback tab shows of a video or a sound. */
export interface MediaPlaybackInfo {
  kind: 'video' | 'audio'
  playback: MediaPlayback
  start: MediaStart
  /** false inside a group, where the options stay as the file has them */
  editable: boolean
  /** false for a link to a file outside the deck */
  embedded: boolean
}

export type SetMediaPlaybackOp = Partial<MediaPlayback> & {
  slideIndex: number
  sourceIds: string[]
  start?: MediaStart
  /** how long the media is, for the effect `start` writes */
  lengthMs?: number
}

export interface SaveMediaResult {
  ok: boolean
  path?: string
  error?: string
}

/** Set Up Show, as the file has it (<p:showPr>). */
export interface DeckShowSetup {
  /** "Using timings, if present"; false advances on clicks and keys alone */
  useTimings: boolean
  loop: boolean
  /** play the narration recorded with the slides */
  showNarration: boolean
  showAnimation: boolean
  /** 1-based first and last slide; null plays all, or the custom show */
  range: { start: number; end: number } | null
  /** id of the custom show to play */
  customShow: number | null
  /** presented by a speaker, browsed in a window, or run at a kiosk */
  type: 'speaker' | 'window' | 'kiosk'
  /** the pen the show starts with, RRGGBB; null: the file names none */
  penColor: string | null
  laserColor: string | null
  /** whether a video has its bar while the mouse is over it */
  mediaControls: boolean
}

/** A custom show as the file lists it. */
export interface StoredCustomShow {
  id: number
  name: string
  slideIndexes: number[]
}

// ── Shape animations (the "Animations" tab) ──────────────────────────

/** Reveal direction for the directional effects. 'bottom' reveals upward (default); the corners are fly only. */
export type AnimDirection =
  'top' | 'bottom' | 'left' | 'right' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'

export type AnimEffectKind =
  | 'appear'
  | 'fade'
  | 'flyIn'
  | 'wipe'
  /** Write-compatible alias for wipe with direction 'top' (the same preset subtype). */
  | 'wipeDown'
  | 'splitIn'
  | 'bounce'
  | 'flipIn'
  | 'zoom' // entrance
  | 'pulse'
  | 'spin'
  | 'grow'
  | 'teeter' // emphasis
  | 'disappear'
  | 'fadeOut'
  | 'flyOut'
  | 'wipeOut'
  | 'shrink'
  | 'zoomOut' // exit
  | 'motionPath' // motion path (move along a path)
  | 'mediaPlay'
  | 'mediaPause'
  | 'mediaStop' // media commands on a video/audio shape
  // the rest of PowerPoint's galleries, each written and played from its own behaviours
  | AnimPresetKind

export type AnimTrigger = 'onClick' | 'withPrev' | 'afterPrev'

/** One animation (list order = play order); sourceId locates the target element. */
export interface AnimationItem {
  sourceId: string
  /** the target is a member of this top-level group, at any depth (`sourceId` is the member's id) */
  groupId?: string
  /**
   * The effect plays on these shapes of the diagram `sourceId` is, not on the whole of it
   * (filled by the main process from the kept effect; none for a part with no shape)
   */
  partIds?: string[]
  /** The sound the effect plays as it starts: its relationship id on the slide (filled by the main process) */
  sound?: string
  /** Target element display name (shown in the animation pane, filled by the main process) */
  targetName: string
  effect: AnimEffectKind
  trigger: AnimTrigger
  durationMs: number
  delayMs: number
  /** Path when effect='motionPath' (SVG subset M/L/C/Z, coordinates 0..1 relative to slide width/height) */
  motionPath?: string
  /** PowerPoint's preset path the effect is (its presetID), while motionPath is still that preset's */
  pathPreset?: number
  /** Effect Options > Origin > Locked: the path stays where it is on the slide when its object moves */
  pathLocked?: boolean
  /** Wipe/fly direction (enters only when the engine models one); the player reads it
   *  so a top wipe does not play bottom-up. Defaults per effect when absent. */
  direction?: AnimDirection
  /** Effect Options off their default, as the engine names them ('vertical', 'out+box') */
  variant?: string
  /** Per-paragraph animation: 0-based paragraph number; default = the whole shape */
  paragraph?: number
  /** On the fill and the line of the shape alone, whose paragraphs come in after it */
  background?: true
  /** Trigger > On Click of: the object whose click plays the effect, outside the slide's own order */
  triggerId?: string
  /** the top-level group that object is a member of */
  triggerGroupId?: string
  /** that object's name (filled by the main process) */
  triggerName?: string
  /**
   * The effect's own XML, for one the file wrote differently from what `effect` writes:
   * it is saved back as it came, stretched when `durationMs` changes, and played from its
   * behaviours. What makes another effect of it (kind, target, direction, option) drops it.
   */
  presetXml?: string
  /**
   * How long what follows the effect waits for it: its text build, its way back and its repeats
   * included, as PowerPoint counts them (filled by the main process)
   */
  spanMs?: number
  /** The theme colours an effect that names one plays with (slot -> RRGGBB) */
  schemeColors?: Record<string, string>
  /** Letters or words of the target's text, for an effect built by letter or by word (filled by the main process) */
  buildUnits?: number
  /** Intervals from the first piece's start to the last one's, when not one per piece (filled by the main process) */
  buildSteps?: number
  /** The target of a built effect draws a fill or a line of its own (filled by the main process) */
  buildBody?: boolean
  /** The target's text laid out in the font styles the effect passes through (filled by the main process) */
  textVariants?: AnimTextVariant[]
}

/** A text laid out again with a font style an effect gives it: the lines as they then break. */
export interface AnimTextVariant {
  bold?: boolean
  italic?: boolean
  font?: string
  /** The font size as a multiple of the text's own */
  size: number
  lines: TextLine[]
}

/** Element pairing key for Morph transitions: cNvPr id / name are stable across pages; sourceId is per-page temporary. */
export interface ShapeKey {
  sourceId: string
  spid: number | null
  name: string
  /** <p:cNvPr hidden="1">: the element is in the file but never drawn (Selection Pane eye) */
  hidden?: boolean
}

/** bodyPr / tcPr vert: how the text of a box or a cell runs */
export type TextVert = 'horz' | import('@genoffice/pptx-engine').TextVert

export type NativeClipboardOp = 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle'

export interface ClipboardContents {
  /** 'slide' and 'elements' mean the last copy was made in this app */
  source: 'slide' | 'elements' | 'external'
  image: boolean
  text: boolean
  html: boolean
}

/** One cell of a pasted table; those another cell covers are listed too */
export interface PasteCell {
  paragraphs: Array<{
    runs: Array<{
      text: string
      bold?: boolean
      italic?: boolean
      underline?: boolean
      strike?: boolean
      baseline?: number
      fontSize?: number
      fontFamily?: string
      color?: string
    }>
    align?: 'left' | 'center' | 'right' | 'justify'
  }>
  gridSpan?: number
  rowSpan?: number
  hMerge?: boolean
  vMerge?: boolean
  fillColor?: string
  anchor?: 't' | 'ctr' | 'b'
  marginsEmu?: { l: number; t: number; r: number; b: number }
  lines: Record<'l' | 'r' | 't' | 'b', { color: string; widthEmu: number } | null>
}

export interface PasteTable {
  /** points; a column that does not say takes a share of the usual width */
  colWidthsPt: Array<number | null>
  rowHeightsPt: Array<number | null>
  cells: PasteCell[][]
}

/** What was copied elsewhere, as the objects it becomes: its tables, and its text in one box */
export interface PasteContentOp {
  slideIndex: number
  tables: PasteTable[]
  paragraphs: EditParagraph[]
}

/** Overwrite-set the whole page's animation list (add/remove/reorder/param changes all use this). */
export interface SetAnimationsOp {
  slideIndex: number
  items: Array<Omit<AnimationItem, 'targetName' | 'triggerName'>>
}

/** Set the transition effect; slideIndex=-1 applies to all pages. */
export interface SetTransitionOp {
  slideIndex: number
  kind: TransitionKind
  variant?: TransitionVariant
}

/** Change parts of the transition a slide already has; keys left out stay. advanceMs null clears the timed advance. */
export interface SetTransitionOptionsOp {
  slideIndex: number
  variant?: TransitionVariant
  durationMs?: number
  advanceOnClick?: boolean
  advanceMs?: number | null
}

/** Batch-write each page's auto-advance time (<p:transition advTm>, ms; ms=null clears). Used by rehearsal timing save. */
export interface SetAdvanceTimesOp {
  times: Array<{ slideIndex: number; ms: number | null }>
}

// ── Section management ────────────────────────────────────────────────

/** Add a section before slide atSlideIndex (the section covers this page to the end of its containing section). */
export interface AddSectionOp {
  atSlideIndex: number
  name: string
}

export interface RenameSectionOp {
  id: string
  name: string
}

/** Delete a section but keep its slides (pages merge into the adjacent section). */
export interface RemoveSectionOp {
  id: string
}

/** Remove a section together with its slides; id null = the unsectioned lead group. */
export interface RemoveSectionSlidesOp {
  id: string | null
}

/** Move a whole section up/down (swapping together with its slides). */
export interface MoveSectionOp {
  id: string
  dir: 'up' | 'down'
}

/** Drag to reorder slides: move slide fromIndex to toIndex (the landing index after remove-then-insert). */
export interface MoveSlideOp {
  fromIndex: number
  toIndex: number
}

/** Hide/unhide a slide (writes <p:sld show="0">, skipped during the show). */
export interface SetSlideHiddenOp {
  slideIndex: number
  hidden: boolean
}

/** Hide/unhide a whole thumbnail selection as one undo step. */
export interface SetSlidesHiddenOp {
  slideIndexes: number[]
  hidden: boolean
}

/** Delete a thumbnail selection as one undo step (refused when nothing would remain). */
export interface DeleteSlidesOp {
  slideIndexes: number[]
}

/** Duplicate a thumbnail selection; the copies land in order after the last selected slide (PowerPoint). */
export interface DuplicateSlidesOp {
  slideIndexes: number[]
  fitWidthPx: number
}

/** Drag-reorder a thumbnail selection: the slides land as a block at gap insertAt (0..slides.length in the pre-move order). */
export interface MoveSlidesOp {
  slideIndexes: number[]
  insertAt: number
}

/** Copy slides onto the app-wide slide clipboard; pngs (one per slide) feed 'picture'-mode pastes. */
export interface CopySlidesOp {
  slideIndexes: number[]
  pngs?: string[]
}

/** Duplicate a page: copy slide sourceIndex and insert after it; clearText empties text yielding a layout-preserving blank page. */
export interface AddSlideOp {
  sourceIndex: number
  clearText?: boolean
  fitWidthPx: number
}

/**
 * Slide paste modes, mirroring PowerPoint's paste options:
 * 'theme' (default) re-binds the slide to a destination layout, 'source' imports
 * the source layout→master→theme chain, 'picture' drops a rendering of the page
 * onto the anchor slide as a picture element.
 */
export type PasteSlideMode = 'theme' | 'source' | 'picture'

/** Paste the copied slide after slideIndex (-1 = at the front). */
export interface PasteSlideOp {
  afterIndex: number
  fitWidthPx: number
  mode?: PasteSlideMode
}

/** Redo the immediately preceding slide paste with another mode (paste-options floater). */
export interface RepasteSlideOp {
  mode: PasteSlideMode
  fitWidthPx: number
}

/** Partial render update; order includes every part path, slides only changed pages. */
export interface SlideUpdate {
  order: string[]
  slides: RenderSlide[]
}

export interface DeckChange {
  slides: RenderSlide[]
  size: { cx: number; cy: number }
  /** Present for a partial update; omitted for a full resync. */
  order?: string[]
}

export interface PasteSlideResult extends SlideUpdate {
  /** First pasted slide ('picture': the anchor slide the bitmaps landed on) */
  index: number
  /** Slides inserted ('picture': 0) */
  count: number
  /** 'picture' mode: the placed picture elements */
  sourceIds?: string[]
}

/** New blank page: inserted after slide sourceIndex, reusing its layout (background/decoration), content empty. */
export interface AddBlankSlideOp {
  sourceIndex: number
  fitWidthPx: number
  /** Land the new slide before sourceIndex instead of after (insert at position 0) */
  before?: boolean
}

/** New blank page (with a specific layout): inserted after slide sourceIndex, rels pointing at layoutPath. */
export interface AddSlideWithLayoutOp {
  sourceIndex: number
  /** Layout path inside the zip, e.g. 'ppt/slideLayouts/slideLayout3.xml' */
  layoutPath: string
  fitWidthPx: number
}

/** Query the pptx's slideLayout list (for the new-slide dropdown panel). */
export interface GetLayoutsResult {
  layouts: Array<{
    /** Zip path; 'builtin:<key>' = built-in standard layout, injected into the package on first use */
    path: string
    name: string
    layoutType: string
    /** Placeholder summary (type/idx/geometry) */
    placeholders: Array<{
      type: string
      idx: string
      x: number
      y: number
      cx: number
      cy: number
      hint: string
    }>
  }>
  /** Slide size (EMU), for normalizing the placeholder previews */
  size: { cx: number; cy: number }
}

/** Element z-order adjustment (elements order = spTree order). */
export type ReorderDirection = 'front' | 'back' | 'forward' | 'backward'
export interface ReorderElementOp {
  slideIndex: number
  sourceId: string
  dir: ReorderDirection
}

/** Table cell text edit: row/col are the model coordinates carried by the render node's cells. */
export interface EditTableCellOp {
  slideIndex: number
  sourceId: string
  row: number
  col: number
  paragraphs: EditParagraph[]
}

/** Table row/column insert/delete; index is the row/column number (tc index), before=true inserts before it. */
export interface TableStructureIpcOp {
  slideIndex: number
  sourceId: string
  kind: 'insert-row' | 'delete-row' | 'insert-col' | 'delete-col'
  index: number
  before?: boolean
}

/** What an edit is made on: the slide shown and what is picked there */
export interface DeckView {
  /** part path of the slide, which it keeps when slides move */
  slide: string
  /** durable ids of the objects picked, or typed in */
  ids: string[]
  /** the cells picked in a table, or the one typed in */
  cells?: Array<{ row: number; col: number }>
}

/** The options of a table style: which rows and columns stand out */
export type TableStyleFlags = Partial<
  Record<'firstRow' | 'lastRow' | 'firstCol' | 'lastCol' | 'bandRow' | 'bandCol', boolean>
>

/** A built-in table style on a table of five rows and columns, for its picture in the gallery */
export interface TableStyleSample {
  id: string
  /** PowerPoint's English name of it, "Medium Style 2 - Accent 1" */
  name: string
  /** what shows through where a cell has no fill */
  bg?: string
  /** row by row */
  cells: Array<{ fill: string | null; ink: string; bold: boolean }>
  /** colors of the lines from the top one on, each by column */
  across: Array<Array<string | null>>
  /** colors of the lines beside the cells of a row, from its left one on, row by row */
  down: Array<Array<string | null>>
}

/** The look of a table: what is left out stays as it is */
export interface TableStylePatch extends TableStyleFlags {
  /** A built-in style, by its GUID */
  styleId?: string
  /** Right-to-left table (tblPr rtl: mirrored grid) */
  rtl?: boolean
  /** #RRGGBB or 'none' */
  shadingColor?: string
  /** colors of the theme, which the cells and lines follow (instead of the plain ones) */
  shadingScheme?: ThemeColorPick
  /** a pattern instead of a color */
  shadingPattern?: PatternFillSpec
  /** the bevel of the cells (ST_BevelPresetType), or 'none' */
  cellBevel?: string
  borderScheme?: ThemeColorPick
  /** #RRGGBB; without it the text color of the theme */
  borderColor?: string
  borderWidthPt?: number
  /** a:prstDash val; 'none' = no line */
  borderDash?: string
  borderPreset?: TableBorderPreset
  /** Its lines go when they are all there already */
  borderToggle?: boolean
}

/** One op on a table as pptx-ops has it (prompts/ops/table.md), without its target; lengths in EMU */
export type TableOp =
  | { op: 'setEffects'; effects: Pick<SetEffectsPatch, 'shadow' | 'reflection'> }
  | {
      op: 'tableStructure'
      kind: TableStructureIpcOp['kind']
      index: number
      before?: boolean
      count?: number
    }
  | { op: 'tableMerge'; kind: 'merge-range'; row: number; col: number; row2: number; col2: number }
  | {
      op: 'tableMerge'
      kind: 'split'
      row: number
      col: number
      cells: Array<{ row: number; col: number }>
      cols: number
      rows: number
      /** the rows as they are drawn: it is what is seen that is divided */
      rowHeights: number[]
    }
  | { op: 'setTableRowHeight'; row: number; hEmu: number }
  | { op: 'setTableColWidth'; col: number; wEmu: number }
  | {
      op: 'setTableCellMargins'
      cells: Array<{ row: number; col: number }>
      margins: Partial<Record<'l' | 'r' | 't' | 'b', number>> | null
    }
  | ({ op: 'setTableStyle'; cells?: Array<{ row: number; col: number }> } & TableStylePatch)
  | ({
      op: 'drawTableLine'
      tool: 'pen' | 'eraser'
      axis: 'cols' | 'rows'
      at: number
      from: number
      to: number
      near: number
      rowHeights: number[]
    } & TablePenPatch)

/** What a border is drawn with */
export type TablePenPatch = Pick<
  TableStylePatch,
  'borderScheme' | 'borderColor' | 'borderWidthPt' | 'borderDash'
>

/** Drag-resize row height (pixel value; the main process converts back to EMU). */
export interface SetTableRowHeightOp {
  slideIndex: number
  sourceId: string
  row: number
  hPx: number
  fitWidthPx: number
}

/** Vertical alignment of cell text. */
export interface SetTableCellAnchorOp {
  slideIndex: number
  sourceId: string
  row: number
  col: number
  anchor: 'top' | 'middle' | 'bottom'
}

/** Picture crop edit: a null srcRect resets to the full image. */
export interface EditPictureSrcRectOp {
  slideIndex: number
  sourceId: string
  /** the group the picture is a member of: its frame then changes by `frame`, not `boxPx` */
  groupId?: string
  /** a member's new frame in its own axes: left and top edges and size, as fractions of the present frame */
  frame?: { l: number; t: number; w: number; h: number }
  /** Crop ratio per edge 0..1; null = remove the crop (full image) */
  srcRect: { l: number; t: number; r: number; b: number } | null
  /** Crop confirm also shrinks the element frame to the on-screen crop frame; applied
   * in the same undo step so one undo restores both frame and crop. Px relative to
   * the fitWidthPx viewport (rotation is left unchanged). Requires fitWidthPx. */
  boxPx?: { x: number; y: number; w: number; h: number }
  fitWidthPx?: number
}

/** The crop of several pictures of one slide, as one undo step. */
export interface EditPictureSrcRectsOp {
  slideIndex: number
  fitWidthPx: number
  items: Array<Pick<EditPictureSrcRectOp, 'sourceId' | 'groupId' | 'frame' | 'srcRect' | 'boxPx'>>
}

/** Group elements: merge ≥2 editable elements into one group. */
export interface GroupElementsOp {
  slideIndex: number
  /** Ids of the elements to group (≥2, all must be text/shape/picture) */
  sourceIds: string[]
}

/** Ungroup: promote the group's children to top-level slide elements. */
export interface UngroupElementOp {
  slideIndex: number
  /** Group element id */
  sourceId: string
}

/**
 * Batch geometry transform (multi-element position ops like align/distribute).
 * Each item is equivalent to an independent editTransform; only positions update, size/rotation unchanged.
 */
export interface BatchEditTransformOp {
  slideIndex: number
  fitWidthPx: number
  items: Array<{
    sourceId: string
    xPx: number
    yPx: number
    wPx: number
    hPx: number
    rotationDeg: number
  }>
}

/** Geometry transform intent: move/resize/rotate. */
export interface EditTransformOp {
  slideIndex: number
  sourceId: string
  /** In-group editing: sourceId is a direct child of that group; the pixel box is in group-local coordinates */
  groupId?: string
  /** Target pixel box (relative to the current fitWidth viewport) + viewport width; the main process converts back to EMU. */
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  rotationDeg: number
  fitWidthPx: number
  /**
   * Live preview during drag (text reflows to the new box width in real
   * time): the first preview of a gesture pushes one undo snapshot; later previews
   * and the final commit (preview omitted/false) push nothing — a whole drag takes one undo step.
   */
  preview?: boolean
  /** A table: with the commit its text and cell margins become as much larger as it is wider now
   *  than before the gesture (Shift on a corner, Lock aspect ratio) */
  scaleText?: boolean
}

/**
 * Several editTransform commits as one undo step (arrow-key nudge, multi-rotate).
 * Each item follows EditTransformOp exactly (group-local boxes, table grid resize).
 */
export interface EditTransformMultiOp {
  slideIndex: number
  fitWidthPx: number
  items: Array<{
    sourceId: string
    groupId?: string
    xPx: number
    yPx: number
    wPx: number
    hPx: number
    rotationDeg: number
  }>
  /** the arrow key it comes from: presses that follow at once are undone together (PowerPoint) */
  nudge?: string
  /** the boxes changed size, so text that fits its box is fitted again */
  resized?: boolean
}

/** One row of the Selection Pane: a top-level object of a slide, frontmost first. */
export interface SlideObjectRow {
  /** the render node's sourceId; a hidden object has no node */
  sourceId: string
  name: string
  hidden: boolean
  kind: string
  locked: boolean
  /** what the object keeps when an edit re-reads the slide and renews `sourceId` */
  key?: string
  /** a group's members, frontmost first */
  children?: SlideObjectChildRow[]
}
/** A member of a group in the Selection Pane, frontmost first among the members of its group */
export interface SlideObjectChildRow {
  /** the render node's sourceId; a hidden member has no node and takes `nv:<nvId>` */
  sourceId: string
  /** the `id` of the member's `<p:cNvPr>`: what names it to `editGroupMember` */
  nvId: string
  name: string
  kind: string
  hidden: boolean
  locked: boolean
  children?: SlideObjectChildRow[]
}
/**
 * Members of a top-level group renamed, hidden, locked or moved among the members of
 * their own group (`to`: the place there, 0 = back), as one undo step. Each of `members`
 * is a sourceId or an nvId.
 */
export interface EditGroupMemberOp {
  slideIndex: number
  groupId: string
  members: string[]
  edit: { name: string } | { hidden: boolean } | { locked: boolean } | { to: number }
}
export interface SetObjectsLockedOp {
  slideIndex: number
  sourceIds: string[]
  locked: boolean
  /** Size > Lock aspect ratio rather than Lock */
  aspect?: boolean
}
/** Moves one top-level object to a place in the stacking order (0 = back) */
export interface MoveObjectOp {
  slideIndex: number
  sourceId: string
  toIndex: number
}
export interface SetObjectsHiddenOp {
  slideIndex: number
  sourceIds: string[]
  hidden: boolean
}

/** A drawing guide: `v` runs top to bottom; `pos` is the fraction of the slide's width or height */
export interface ViewGuide {
  axis: 'v' | 'h'
  pos: number
  /** `#RRGGBB` when the file names a plain color; changed, it becomes the guide's color */
  color?: string
  /** the guide's own XML in the file, carried back as it is */
  inner?: string
  /** false for a guide the file does not mark as drawn by hand; carried back as it is */
  userDrawn?: boolean
}
/** Grid and guides as the file keeps them */
export interface DeckViewSettings {
  /** what a file written with the flag says; null when it has none and the app's own choice holds */
  showGuides: boolean | null
  snapToGrid: boolean
  /** the grid spacing as a fraction of the slide's width */
  gridSpacing: number
  gridSpacingEmu: number
  /** null when the file lists none */
  guides: ViewGuide[] | null
}
export interface SetViewSettingsOp {
  snapToGrid?: boolean
  gridSpacingEmu?: number
  guides?: ViewGuide[]
}
/** The guides a slide shows from its layout and its master; they are moved in the master view */
export interface InheritedGuides {
  layout: ViewGuide[]
  master: ViewGuide[]
}

/**
 * Connector endpoint edit: new endpoint positions in viewport px,
 * plus optional attachment changes for either end (undefined = keep the current
 * attachment, null = detach, object = attach to targetId's connection point idx
 * — 0 top, 1 left, 2 bottom, 3 right).
 */
/** Edit Points commit: freeform path in box-local px (w/h = the element box), converted to EMU in main. */
export interface SetShapeGeometryOp {
  slideIndex: number
  sourceId: string
  pathPx: { w: number; h: number; cmds: CustGeomPathCmd[] }
  fitWidthPx: number
  groupId?: string
  preview?: boolean
}

export interface EditConnectorEndpointsOp {
  slideIndex: number
  sourceId: string
  x1Px: number
  y1Px: number
  x2Px: number
  y2Px: number
  fitWidthPx: number
  start?: { targetId: string; idx: number } | null
  end?: { targetId: string; idx: number } | null
}

/** Overwrite-write speaker notes (\n splits paragraphs). */
export interface SetNotesOp {
  slideIndex: number
  text: string
}

/** Add a comment (the author is the system username fetched by the main process). */
export interface AddCommentOp {
  slideIndex: number
  text: string
  /** the comment this one answers */
  parent?: { authorId: number; idx: number }
}

/** A comment with the object it is about, by its id on the slide as it is now */
export type PaneComment = SlideComment & { sourceId?: string }

/** Marks a threaded comment as resolved, or opens it again */
export interface ResolveCommentOp extends DeleteCommentOp {
  resolved: boolean
}

/** The deck beside the open one; `failed` when its file could not be read */
export interface CompareOpened {
  name: string
  failed?: boolean
}

/** What to take over from the deck beside this one, of the comparison read last */
export type CompareTakeOp = { all: true } | { all?: false; wanted: SlidePick[] }

export type CompareTaken = SlideUpdate & { sections: SectionInfo[] }

/** What the accessibility check reads of the deck itself */
export interface AccessibilityFacts {
  slides: SlideFacts[]
  sections: SectionInfo[]
}

/** A title for a slide that has none; `hidden` puts it above the slide, where it is only read out */
export interface AddTitleOp {
  slideIndex: number
  text: string
  hidden?: boolean
}

/** Delete a comment: uniquely located by (authorId, idx). */
export interface DeleteCommentOp {
  slideIndex: number
  authorId: number
  idx: number
}

// ── New insert capabilities (charts / SmartArt / icons / audio-video / 3D / links / header-footer) ──

/** Insert a chart: built-in sample or custom data; the main process writes the chart part. */
export interface AddChartOp {
  slideIndex: number
  /** 'barH' = horizontal bar (mapped to kind 'bar' + barDir 'bar' in the main process) */
  kind:
    | 'bar'
    | 'bar3D'
    | 'bar3DStacked'
    | 'bar3DPercentStacked'
    | 'bar3DStandard'
    | 'barH3D'
    | 'barH3DStacked'
    | 'barH3DPercentStacked'
    | 'line3D'
    | 'area3D'
    | 'area3DStacked'
    | 'area3DPercentStacked'
    | 'barStacked'
    | 'barPercentStacked'
    | 'barH'
    | 'barHStacked'
    | 'barHPercentStacked'
    | 'line'
    | 'lineStacked'
    | 'linePercentStacked'
    | 'area'
    | 'areaStacked'
    | 'areaPercentStacked'
    | 'pie'
    | 'pie3D'
    | 'doughnut'
    | 'scatter'
    | 'bubble'
    | 'bubble3D'
    | 'stockHLC'
    | 'stockOHLC'
    | 'surface3D'
    | 'surfaceWireframe3D'
    | 'contour'
    | 'contourWireframe'
    | 'radar'
    | 'comboBarLine'
    | 'lineNoMarkers'
    | 'lineStackedNoMarkers'
    | 'linePercentStackedNoMarkers'
    | 'lineMarkers'
    | 'lineStackedMarkers'
    | 'linePercentStackedMarkers'
    | 'scatterMarkers'
    | 'scatterSmoothMarkers'
    | 'scatterSmooth'
    | 'scatterStraightMarkers'
    | 'scatterStraight'
    | 'comboBarLinePrimary'
    | 'comboBarLineSecondary'
    | 'comboAreaColumn'
    | 'treemap'
    | 'sunburst'
    | 'histogram'
    | 'pareto'
    | 'boxWhisker'
    | 'waterfall'
    | 'funnel'
  title?: string
  /** Gridlines, bar spacing, a doughnut's hole and the legend, as PowerPoint gives a new chart of the kind */
  gridlines?: boolean
  catGridlines?: boolean
  holeSizePct?: number
  legendPos?: 'b' | 't' | 'none'
  gapWidthPct?: number
  overlapPct?: number
  catAxisTickOut?: boolean
  categories: string[]
  series: Array<{ name: string; values: number[] }>
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
}

/** Insert SmartArt: a real diagram where the layout has one, else a shape group. */
export interface AddSmartArtOp {
  slideIndex: number
  layout:
    | 'list'
    | 'process'
    | 'cycle'
    | 'hierarchy'
    | 'pyramid'
    | 'matrix'
    | 'venn'
    | 'verticalBlockList'
    | 'horizontalBulletList'
    | 'verticalChevronList'
    | 'chevronList'
    | 'continuousBlockProcess'
    | 'pyramidList'
    | 'basicTimeline'
    | 'targetList'
    | 'basicTarget'
    | 'hierarchyList'
    | 'radialList'
    | 'verticalPictureAccentList'
    | 'continuousPictureList'
    | 'bendingPictureAccentList'
  items: string[]
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  fitWidthPx: number
}

export type SmartArtNodeAction =
  | 'addAfter'
  | 'addBefore'
  | 'addAbove'
  | 'addBelow'
  | 'addBullet'
  | 'addAssistant'
  | 'promote'
  | 'demote'
  | 'moveBefore'
  | 'moveAfter'
  | 'delete'
  | 'setText'

export const SMARTART_BRANCHES = ['standard', 'both', 'leftHanging', 'rightHanging'] as const
export type SmartArtBranch = (typeof SMARTART_BRANCHES)[number]

/** One of the SmartArt Design tab's edits of a real diagram */
export type SmartArtEdit =
  | {
      kind: 'node'
      action: SmartArtNodeAction
      /** the item's place: its index among the top-level items, then under each parent */
      node: number[]
      /** the item's model id: when given it names the item, wherever it has moved to */
      id?: string
      text?: string
      keepChildren?: boolean
    }
  | { kind: 'layout'; layout: AddSmartArtOp['layout'] }
  /** a choice of Change Colors, and of SmartArt Styles, by its key */
  | { kind: 'colors'; colors: string }
  /** Recolor Pictures in SmartArt Graphic, on or off */
  | { kind: 'recolorPictures'; on: boolean }
  | { kind: 'style'; style: string }
  | { kind: 'direction'; rtl: boolean }
  /** Layout of an Organization Chart: how the items under the item at `node` are set */
  | { kind: 'branch'; node: number[]; branch: SmartArtBranch }
  | { kind: 'reset' }
  | { kind: 'convert'; to: 'shapes' | 'text' }
  /** a picture into a place of the diagram, or out of it; no `node` for the diagram's one place */
  | { kind: 'picture'; node?: number[]; base64?: string; ext?: string; remove?: true }
export interface SmartArtEditOp {
  slideIndex: number
  sourceId: string
  edit: SmartArtEdit
}

/**
 * Insert a bitmap, either at a renderer-chosen frame (rasterized icons etc.) or,
 * given only its pixel size, at the PowerPoint size main derives from the bytes' dpi.
 */
export type AddImageBytesOp = {
  slideIndex: number
  /** base64 without the data: prefix */
  base64: string
  ext: string
  fitWidthPx: number
  name?: string
} & (
  | { xPx: number; yPx: number; wPx: number; hPx: number }
  | { naturalPx: { width: number; height: number }; centerPx?: { x: number; y: number } }
)

export type { PictureFormatPatch }
/** Corrections, Color, Picture Styles and Reset Picture on the Picture Format tab */
export interface FormatPictureOp {
  slideIndex: number
  sourceId: string
  patch: PictureFormatPatch
  /** the renderer could not measure the image: `patch.size` takes its height from the image part */
  sizeFromImage?: boolean
  /** every picture the pick reaches (default: `sourceId` alone), each with its own baked image */
  targets?: Array<
    ElementTarget & {
      baked?: { base64: string; ext: string }
      imageEffects?: PictureFormatPatch['imageEffects']
    }
  >
}
export interface PictureTargetRef {
  slideIndex: number
  sourceId: string
  groupId?: string
}
export type PictureImageEffects = NonNullable<PictureFormatPatch['imageEffects']>
/** Compress Pictures: `sourceIds` limits it to those pictures of `slideIndex`; `ppi` null keeps the resolution */
export interface CompressPicturesOp {
  slideIndex: number
  sourceIds?: string[]
  ppi: number | null
  deleteCropped: boolean
  /** Use Original Quality: a rewritten JPEG is stored at the highest quality */
  original?: boolean
}
export interface SetAltTextOp {
  slideIndex: number
  sourceId: string
  text: string
  /** there for the look only: it is not read out, and has no text */
  decorative?: boolean
}

/** Swap a picture's backing image in place: frame, z-order, border and effects survive. */
export interface ReplacePictureBytesOp {
  slideIndex: number
  sourceId: string
  /** base64 without the data: prefix */
  base64: string
  ext: string
  /** Keep the crop window — only valid when the new image shares the old one's pixel geometry (e.g. background removal) */
  keepSrcRect?: boolean
}

/**
 * Insert media the renderer holds (screen-recording webm) or a media file it was
 * handed a path for (drop). A path lets main derive the video poster from the
 * system thumbnail; bytes get a solid placeholder.
 */
export type AddMediaBytesOp = {
  slideIndex: number
  kind: 'video' | 'audio'
  ext: string
  fitWidthPx: number
  name?: string
  /** Frame size when the producer knows it (screen-recording track settings) */
  natural?: { width: number; height: number }
  /** Drop point to center on (fitWidthPx-scaled slide px); defaults to the slide center */
  centerPx?: { x: number; y: number }
} & ({ base64: string } | { path: string })

export interface AddMediaResult {
  slide: RenderSlide
  sourceId: string
  /** Localized note when in-app playback will be broken (AVI, unsupported audio codec) */
  warning?: string
}

export interface SetLinkOp {
  slideIndex: number
  sourceId: string
  /** null = clear the link */
  target: LinkTargetOp | null
}

/** Header/footer (applied to all pages). */
export interface HeaderFooterOp {
  footer?: string | null
  slideNum?: boolean
  date?: string | null
  /** Write the date as a dynamic datetime field (auto-updates when opened in PowerPoint) */
  dateAuto?: boolean
  fitWidthPx: number
}

/** Chart edit (charts created by this app): change type / data / colors. */
export interface EditChartOp {
  slideIndex: number
  sourceId: string
  groupId?: string
  /** Change chart type (rebuilds the chart part); undefined = unchanged; 'barH' = horizontal bar */
  kind?:
    | 'bar'
    | 'bar3D'
    | 'bar3DStacked'
    | 'bar3DPercentStacked'
    | 'bar3DStandard'
    | 'barH3D'
    | 'barH3DStacked'
    | 'barH3DPercentStacked'
    | 'line3D'
    | 'area3D'
    | 'area3DStacked'
    | 'area3DPercentStacked'
    | 'barStacked'
    | 'barPercentStacked'
    | 'barH'
    | 'barHStacked'
    | 'barHPercentStacked'
    | 'line'
    | 'lineStacked'
    | 'linePercentStacked'
    | 'area'
    | 'areaStacked'
    | 'areaPercentStacked'
    | 'pie'
    | 'pie3D'
    | 'doughnut'
    | 'scatter'
    | 'bubble'
    | 'bubble3D'
    | 'stockHLC'
    | 'stockOHLC'
    | 'surface3D'
    | 'surfaceWireframe3D'
    | 'contour'
    | 'contourWireframe'
    | 'radar'
    | 'comboBarLine'
    | 'lineNoMarkers'
    | 'lineStackedNoMarkers'
    | 'linePercentStackedNoMarkers'
    | 'lineMarkers'
    | 'lineStackedMarkers'
    | 'linePercentStackedMarkers'
    | 'scatterMarkers'
    | 'scatterSmoothMarkers'
    | 'scatterSmooth'
    | 'scatterStraightMarkers'
    | 'scatterStraight'
    | 'comboBarLinePrimary'
    | 'comboBarLineSecondary'
    | 'comboAreaColumn'
    | 'treemap'
    | 'sunburst'
    | 'histogram'
    | 'pareto'
    | 'boxWhisker'
    | 'waterfall'
    | 'funnel'
  /** Replace data (rebuilds the chart part); undefined = unchanged */
  categories?: string[]
  /** null = an empty cell */
  series?: Array<{ name: string; values: Array<number | null> }>
  /** Color scheme name (see CHART_COLOR_SCHEMES); undefined = unchanged */
  colorScheme?: string
  title?: string
  /** Chart element toggles (undefined = unchanged; styles not specified during a rebuild keep the current state) */
  legendPos?: 'b' | 't' | 'r' | 'l' | 'none'
  dataLabels?: boolean
  /** Which marks are labelled, with what and where; without it `dataLabels` are the values
   *  of every series */
  dataLabelSpec?: {
    on: 'all' | 'lastSeries' | 'lastPoint'
    value?: boolean
    seriesName?: boolean
    categoryName?: boolean
    percent?: boolean
    pos?: 'inEnd' | 'ctr' | 'r'
  }
  /** Major tick marks standing out from the value / category axis */
  valAxisTickOut?: boolean
  catAxisTickOut?: boolean
  /** Delete the category axis, or draw it without its line */
  catAxisHidden?: boolean
  catAxisLineHidden?: boolean
  /** Line charts: drop lines to the axis, lines from the highest to the lowest point */
  dropLines?: boolean
  hiLowLines?: boolean
  gridlines?: boolean
  minorGridlines?: boolean
  /** Gridlines standing on the category axis: the X axis of an X Y chart */
  catGridlines?: boolean
  catMinorGridlines?: boolean
  /** A doughnut's hole, percent of its diameter */
  holeSizePct?: number
  /** The data table under the category axis */
  dataTable?: boolean
  /** Axis title: '' = clear */
  catAxisTitle?: string
  valAxisTitle?: string
  /** Bar gap % (c:gapWidth) */
  gapWidthPct?: number
  /** Overlap of the bars in a clustered category, % (c:overlap; 0 = none) */
  overlapPct?: number
  /** Hide the value axis (c:delete) */
  valAxisHidden?: boolean
  /** Switch rows/columns: categories <-> series */
  switchRowCol?: boolean
  /** Per-point fill overrides, data row → pointIdx → color (null clears back to the series color) */
  pointColors?: Record<number, Record<number, string | null>>
  /** One series' color, by data row */
  seriesColors?: Record<number, string>
  /** 3-D columns and bars: the solid one series is drawn as, by data row (c:ser/c:shape) */
  seriesShapes?: Record<
    number,
    'box' | 'cylinder' | 'cone' | 'coneToMax' | 'pyramid' | 'pyramidToMax'
  >
}

// ── Export (PDF / images) ─────────────────────────────────────────────

/** Export as images: the renderer has already rendered hi-res pages; the main process only writes them to disk. */
export interface ExportImagesOp {
  /** Target directory (absolute path chosen via pickExportDir) */
  dir: string
  /** File base name (without extension), written as <baseName>-01.png / -02.png … (or .jpg) */
  baseName: string
  /** Image format of the rendered pages; anything but 'jpg' is written as .png */
  format?: 'png' | 'jpg'
  /** base64 per page image (without the data: prefix), in page order */
  pngsBase64: string[]
  /**
   * Save As › PNG: the name the Save As dialog returned (`deck.png`). The main
   * process accepts it once for this tab and writes `deck.png` for one page or
   * `deck-01.png`, `deck-02.png`, … beside it; `dir` and `baseName` are unused.
   */
  saveAsTarget?: string
}

export interface ExportImagesResult {
  ok: boolean
  /** Absolute paths of the written files (in page order) */
  paths?: string[]
  error?: string
}

/** Save as Picture: one PNG of the selected elements, written where the save dialog points */
export interface SavePictureOp {
  /** base64 PNG (without the data: prefix) */
  pngBase64: string
  /** Suggested file name without extension */
  defaultName: string
}

export interface SavePictureResult {
  /** Cancel = ok:false without an error */
  ok: boolean
  path?: string
  error?: string
}

/**
 * Clickable link overlay on one exported PDF page: rect as fractions of the
 * page box (0..1), href = URL or in-document page anchor ("#pgN"). The print
 * window lays them over the page image as transparent <a> boxes, which
 * printToPDF turns into PDF link annotations.
 */
export interface ExportPdfLink {
  x: number
  y: number
  w: number
  h: number
  href: string
}

/** One exported page: vector SVG markup (text stays text) or a base64 PNG fallback. */
export type ExportPdfPage = { svg: string } | { png: string }

/** Export as PDF: the main process lays the pages out in a hidden window then printToPDF. */
export interface ExportPdfOp {
  /** Target pdf absolute path (chosen via pickExportPdfPath) */
  filePath: string
  /** Pages in order */
  pages: ExportPdfPage[]
  /** Rendered pixel width/height of the slide page (used to compute the PDF page aspect ratio) */
  widthPx: number
  heightPx: number
  /** Per-page clickable link overlays (element + text-run hyperlinks), same order as pages */
  links?: ExportPdfLink[][]
  /** @font-face rules (data: URLs) for faces the SVG text uses that the print window lacks */
  fontCss?: string
}

export interface ExportPdfResult {
  ok: boolean
  path?: string
  error?: string
}

/** Print: same page assembly as ExportPdfOp, using the system print dialog. */
export interface PrintSlidesOp {
  pngsBase64: string[]
  widthPx: number
  heightPx: number
  /** Layout: full slides / handouts (N per page) / notes pages (slide + notes text) */
  layout?: PrintLayout
  /** Per-page notes text for the notes layout (same order as pngsBase64) */
  notes?: string[]
  /** What the notes master puts on each page, and the handout master */
  notesPages?: { frames: NotesPageFrames; texts: NotesPageText[][] }
  handoutPages?: HandoutPages
  /** Paper orientation for handout/notes pages (full pages always follow the slide ratio) */
  orientation?: 'portrait' | 'landscape'
  /** Border around full-page slides */
  frame?: boolean
}

/** Show sync state from presenter view -> audience window (absolute state mirror; audience seek is idempotent) */
export interface ShowSyncState {
  /** Original index of the current page */
  idx: number
  /** Number of in-page animation steps already played */
  played: number
  /** Whether the current step is playing (audience plays that step from the start) */
  playing: boolean
  /** Whether the page was come to from its beginning; one gone back to is shown played through */
  fresh: boolean
  /** The transition into the page, for as long as it plays; the audience plays the same one */
  turn?: ShowTurnSync
  /** Trigger sequences fired on this page, by trigger object: steps done, one running or not */
  triggers?: Record<string, { played: number; playing: boolean }>
  /** Reached the "end of show" black screen */
  ended: boolean
  /** Presenter toggled black screen (B key/toolbar button) */
  black: boolean
  /** Presenter toggled white screen (W key); absent from older presenters */
  white?: boolean
  /** The laser dot's colour */
  laserColor?: string
}

/** A page turn under way in a show. */
export interface ShowTurnSync {
  /** One number per page turn */
  nonce: number
  /** Original index of the page left; null at the start of the show */
  from: number | null
  play: {
    kind: Exclude<TransitionKind, 'none' | 'random'>
    variant: TransitionVariant | null
    durationMs: number
  }
  /** A step back out of a page: its transition runs from its end to its start */
  back?: boolean
  /** A press ended it before its time */
  cut?: boolean
}

/** Presenter ink/laser event; coordinates are 0..1 normalized relative to the slide area (laser x<0 = off) */
export type ShowInkEvent =
  | { type: 'laser'; x: number; y: number }
  | { type: 'stroke-start'; x: number; y: number; color: string; tool?: 'pen' | 'highlighter' }
  | { type: 'stroke-move'; x: number; y: number }
  /** the strokes of the slide now on screen, after an erase or a slide change */
  | {
      type: 'set'
      strokes: Array<{ tool: 'pen' | 'highlighter'; color: string; points: number[] }>
    }
  | { type: 'clear' }

/**
 * Navigation actions sent back from the audience window: its keys, and a click with its place
 * on the slide (0..1 across and down it; null off the slide)
 */
export type AudienceNavAction =
  'next' | 'prev' | 'exit' | { click: { x: number; y: number } | null }

export type MenuCommand =
  | 'open'
  | 'save'
  | 'save-as'
  | 'export-pdf'
  | 'export-video'
  | 'export-images'
  | 'export-images-jpg'
  | 'print'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'

/** Which of a design template's two sample covers to draw: Korean for a Korean UI, English otherwise */
export type TemplateCoverLang = 'ko' | 'en'

/** One page of a web page read for the AI (the shared ai:read-url handler) */
export type ReadUrlResult =
  | {
      ok: true
      /** the final address after redirects */
      url: string
      title?: string
      text: string
      /** where this slice of the text starts */
      offset: number
      totalChars: number
      truncated: boolean
      /** where the next slice starts; only when truncated */
      nextOffset?: number
    }
  | { ok: false; error: string; errorCode: string }

export interface SlidesApi {
  /** current UI language (persisted by the shell in app-settings.json) */
  getLanguage: () => Promise<
    'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'de' | 'es' | 'th' | 'id' | 'ru' | 'ar'
  >
  /** language switched from the shell home page */
  onLanguageChanged: (
    handler: (
      lang: 'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'de' | 'es' | 'th' | 'id' | 'ru' | 'ar',
    ) => void,
  ) => () => void
  /** current UI theme preference (persisted by the shell in app-settings.json) */
  getTheme: () => Promise<UiTheme>
  /** theme switched from the shell home page */
  onThemeChanged: (handler: (theme: UiTheme) => void) => () => void
  /** shell-wide AutoSave default (see useAutoSavePref) */
  getAutoSaveDefault: () => Promise<AutoSaveDefault>
  onAutoSaveDefaultChanged: (handler: (value: AutoSaveDefault) => void) => () => void
  /** AI panel text size + chat-input spellcheck (Settings → General in the shell) */
  getAiPanelPrefs: () => Promise<AiPanelPrefs>
  setAiPanelPrefs(patch: Partial<AiPanelPrefs>): Promise<AiPanelPrefs>
  onAiPanelPrefsChanged: (handler: (prefs: AiPanelPrefs) => void) => () => void
  /** press on the shell chrome (tab strip is a sibling WebContentsView whose
   *  clicks produce no DOM event here) — dismiss open popovers */
  onChromePressed: (handler: () => void) => () => void
  /** snap the host window in/out of instant fullscreen for the slideshow
   *  (macOS simpleFullScreen — skips the animated Space transition) */
  setShowFullScreen: (on: boolean) => Promise<void>
  openPptx: (fitWidthPx: number) => Promise<OpenResult | null>
  openPptxPath: (path: string, fitWidthPx: number) => Promise<OpenResult | null>
  /** Korean name and Hangul coverage of the enumerated families (read from the font
   *  files); families that are not Korean are left out */
  fontFamilyInfo: (families: readonly string[]) => Promise<Array<[string, FontFamilyInfo]>>
  /** Faces referenced by layouts so far, so that drawing uses the measuring font: private ones
   *  (files invisible to Chromium — DFonts/cloud fonts), which the renderer registers as
   *  FontFaces, and `installed` ones, which it registers where the page cannot draw them by name. */
  privateFontFaces: () => Promise<
    Array<{
      id: string
      family: string
      bold: boolean
      italic: boolean
      weight?: string
      stretch?: string
      /** the file face the id serves now; changes when an installed font replaces a deck subset */
      src: string
      installed?: true
      /** it carries pictures of its letters for small sizes, by which the page may set its text */
      strikes?: true
    }>
  >
  /** Single-face sfnt bytes for one private face (null = gone/unreadable) */
  privateFontData: (id: string) => Promise<ArrayBuffer | null>
  /** Faces (by their `src`) the page could not load: the layout stops using them */
  privateFontRejected: (srcs: string[]) => Promise<void>
  /** File picker → install local font files into the user font store */
  fontInstallLocal: () => Promise<{ families: string[] }>
  /** Open the bundled template font folder in Explorer; false when it could not be opened */
  openTemplateFontsFolder: () => Promise<boolean>
  /** A built-in template's sample cover laid out as one slide (no document involved); null for an unknown id */
  renderTemplateCover: (id: string, lang: TemplateCoverLang) => Promise<RenderSlide | null>
  renderTemplatePreview: (
    id: string,
    lang: TemplateCoverLang,
    role: SlideTemplatePreviewRole,
  ) => Promise<RenderSlide | null>
  /** The user font store changed (local install): re-sync private FontFaces */
  onFontsChanged: (handler: () => void) => () => void
  /** null: nothing is queued. After an OpenFailure the file stays queued, so calling again retries it. */
  consumePendingOpen: (fitWidthPx: number) => Promise<OpenResult | OpenFailure | null>
  /** Headless export mode: the PDF path this hidden renderer must export to, null in normal use */
  consumeHeadlessExport: () => Promise<string | null>
  /** Headless export mode: report the export outcome so the main process can quit */
  headlessExportDone: (result: { ok: boolean; error?: string }) => void
  /** New blank presentation (single blank 16:9 page, untitled) */
  /** `size` (EMU): the "Use for New Presentations" slide size; omitted keeps the 16:9 template */
  newBlank: (
    fitWidthPx: number,
    size?: { cx: number; cy: number },
    grid?: { snapToGrid: boolean; gridSpacingEmu: number },
  ) => Promise<OpenResult>
  /** Land generated pages: each pageMarkers entry is a marker (cloudpptx:<path>) redeemable for a one-slide pptx.
   *  mode="append" merges the new pages onto the existing deck (appendedFrom = existing page count);
   *  mode="replace_at" redoes page atIndex in place from a single marker (other pages untouched, undoable, replacedIndex = that page's index);
   *  mode="insert_at" inserts a new page at atIndex from a single marker (later pages shift back, undoable, insertedIndex = that page's index);
   *  when the pipeline fails it falls back to element-level mode, fallbackReason explains why;
   *  deckName = the deck name AI derived from user input, used as the filename when saving a new draft (falls back to timestamp naming) */
  landGeneratedPages: (
    pageMarkers: string[],
    fitWidthPx: number,
    mode?: 'replace' | 'append' | 'replace_at' | 'insert_at',
    atIndex?: number,
    deckName?: string,
  ) => Promise<
    | (OpenResult & {
        appendedFrom?: number
        replacedIndex?: number
        insertedIndex?: number
        fallbackReason?: string
        imageFailures?: { page: number; url: string }[]
      })
    | { error: string }
  >
  /** Single-page generation: a JSON slide spec (LLM output) built directly into a one-slide pptx temp file; the marker goes into a landGeneratedPages pageMarkers slot */
  localGeneratePage: (op: {
    specJson: string
    /** Settings › General fonts for runs the spec leaves without a font (only when they apply to this deck) */
    defaultFonts?: { title: string; body: string }
  }) => Promise<{ ok: boolean; marker?: string; error?: string; imageFailures?: string[] }>
  editText: (op: EditTextOp) => Promise<RenderSlide | null>
  /** Change font/size on selected elements wholesale (elements without text ignored; returns null if all ignored) */
  setElementFont: (op: SetElementFontOp) => Promise<RenderSlide | null>
  /** One undo step whatever the scope; null when no text there took the language */
  setTextLanguage: (op: SetTextLanguageOp) => Promise<SlideUpdate | null>
  /** Change paragraph format on selected elements (bullet/line spacing/paragraph spacing/align; elements without text ignored) */
  setElementParagraphFormat: (op: SetElementParagraphFormatOp) => Promise<RenderSlide | null>
  /** Replace (when count=0, update is null and no history step is created) */
  findReplace: (op: FindReplaceOp) => Promise<{ count: number; update: SlideUpdate | null } | null>
  /** Switch/reset the layout of an existing page */
  setSlideLayout: (op: SetSlideLayoutOp) => Promise<RenderSlide | null>
  /** Slide size (returns the fully rebuilt RenderSlide set + current size marker) */
  setSlideSize: (op: SetSlideSizeOp) => Promise<RenderSlide[] | null>
  /** Current slide size (EMU) */
  getSlideSize: () => Promise<{ cx: number; cy: number } | null>
  editTransform: (op: EditTransformOp) => Promise<RenderSlide | null>
  /** Multi-selection nudge/rotate: every item commits like editTransform, all in one undo step */
  editTransformMulti: (op: EditTransformMultiOp) => Promise<RenderSlide | null>
  /** Escape during a previewed resize: drop the gesture's preview frames and its undo snapshot */
  cancelTransformPreview: (op: { slideIndex: number }) => Promise<RenderSlide | null>
  /** Connector endpoint drag: reposition ends and attach/detach shape anchors (stCxn/endCxn) */
  editConnectorEndpoints: (op: EditConnectorEndpointsOp) => Promise<RenderSlide | null>
  /** Batch position update (align/distribute); all items share one undo step */
  batchEditTransform: (op: BatchEditTransformOp) => Promise<RenderSlide | null>
  /** Read-only: RenderSlide for every page of the current session (E2E driver/debug use) */
  getRenderSlides: () => Promise<RenderSlide[] | null>
  /** Update the picture crop srcRect (0..1 ratios; null = full image); returns the updated page */
  editPictureSrcRect: (op: EditPictureSrcRectOp) => Promise<RenderSlide | null>
  editPictureSrcRects: (op: EditPictureSrcRectsOp) => Promise<RenderSlide | null>
  /** the slide is reparsed: `sourceId` is the picture's new id */
  formatPicture: (
    op: FormatPictureOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string; targets: ElementTarget[] } | null>
  /** The image a picture's saturation, tone and artistic effect are applied to, and those it has now */
  pictureEffectSource: (
    op: PictureTargetRef,
  ) => Promise<{ base64: string; ext: string; effects: PictureImageEffects | null } | null>
  compressPictures: (op: CompressPicturesOp) => Promise<{
    changed: number
    savedBytes: number
    slides: RenderSlide[] | null
    /** a layout or master changed, so every slide was read again and its element ids are new */
    reparsed?: boolean
    /** run from Slide Master view: every layout and master as it shows now */
    master?: Array<{ partPath: string; slide: RenderSlide }>
  } | null>
  getAltText: (op: { slideIndex: number; sourceId: string }) => Promise<string>
  setAltText: (op: SetAltTextOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  getViewSettings: () => Promise<DeckViewSettings | null>
  /** true when the file changed */
  setViewSettings: (op: SetViewSettingsOp) => Promise<boolean>
  inheritedGuides: (slideIndex: number) => Promise<InheritedGuides>
  getThemeColors: () => Promise<{ name: string; colors: Record<string, string> } | null>
  /** The theme color grid of a slide (null: of what is open in the master views): ten colors, then five rows of shades */
  getThemePalette: (slideIndex: number | null) => Promise<ThemePaletteCell[][] | null>
  /** The deck in other theme colors; null = it has them already */
  setThemeColors: (op: SetThemeColorsOp) => Promise<RenderSlide[] | null>
  /** Whole-picture opacity */
  editPictureOpacity: (op: EditPictureOpacityOp) => Promise<RenderSlide | null>
  /** Shape picture fill (the main process shows the image picker dialog; cancel returns null) */
  editImageFill: (op: EditFillImageOp) => Promise<RenderSlide | null>
  /** Change a shape's preset geometry (keeps transform/fill/outline/text); returns the updated page.
   * groupId targets a child inside a group (in-group editing). */
  changeShape: (op: {
    slideIndex: number
    sourceId: string
    prst: string
    groupId?: string
  }) => Promise<RenderSlide | null>
  /** Preset-geometry adjust values ("yellow handle" drag). preview follows the
   * edit-transform gesture semantics: one whole drag = one undo step. */
  setShapeAdjust: (op: {
    slideIndex: number
    sourceId: string
    adjust: Record<string, number>
    /** the handle is that of the text's warp of this name, not of the shape */
    warp?: string
    groupId?: string
    preview?: boolean
  }) => Promise<RenderSlide | null>
  /** Edit Points: replace the shape geometry with a freeform path. preview as setShapeAdjust. */
  setShapeGeometry: (op: SetShapeGeometryOp) => Promise<RenderSlide | null>
  /** Text box vertical alignment */
  setTextAnchor: (op: {
    slideIndex: number
    sourceId: string
    /** every shape given, in one undo step; `sourceId` is ignored when set */
    sourceIds?: string[]
    /** group members, named with their top-level group, in the same undo step */
    members?: Array<Required<ElementTarget>>
    anchor: 'top' | 'middle' | 'bottom'
  }) => Promise<RenderSlide | null>
  /** Shape/picture effects (shadow / glow / soft edge); null clears an effect */
  setEffects: (op: SetEffectsOp) => Promise<RenderSlide | null>
  setTextEffects: (op: SetTextEffectsOp) => Promise<RenderSlide | null>
  /** Text box body properties (direction / autofit / internal margins / wrap) */
  setTextBodyProps: (op: {
    slideIndex: number
    sourceId: string
    /** every shape given, in one undo step; `sourceId` is ignored when set */
    targets?: ElementTarget[]
    props: {
      vert?: TextVert
      autofit?: 'none' | 'shrink' | 'resize'
      /** Internal margins (EMU); only the provided sides are written */
      insets?: Partial<{ l: number; t: number; r: number; b: number }>
      wrap?: boolean
      numCol?: number
      /** Gap between columns (EMU) */
      spcCol?: number
    }
  }) => Promise<RenderSlide | null>
  /** What a paste could take from the clipboard right now, for Paste Special */
  clipboardContents: () => Promise<ClipboardContents>
  /**
   * External clipboard content probe (internal/slide = last copy came from this app).
   * `only` reads that one kind whatever else is there, markers of this app included.
   */
  clipboardExternal: (only?: 'image' | 'text' | 'html') => Promise<
    | { kind: 'internal' }
    | { kind: 'slide' }
    | { kind: 'image'; base64: string; ext: string }
    | { kind: 'text'; text: string }
    /** the whole of what was copied, its style sheet included */
    | { kind: 'html'; html: string }
    | { kind: 'none' }
  >
  /** Puts copied text and tables on the slide, each a new object, in one undo step */
  pasteContent: (op: PasteContentOp) => Promise<{ slide: RenderSlide; sourceIds: string[] } | null>
  /** Group ≥2 editable elements; returns the updated page + new group id */
  groupElements: (op: GroupElementsOp) => Promise<{ slide: RenderSlide; groupId: string } | null>
  /** Ungroup; children promoted to top level (coordinates converted), returns the updated page */
  ungroupElement: (op: UngroupElementOp) => Promise<RenderSlide | null>
  addElement: (op: AddElementOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  insertObject: (op: InsertObjectOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** How a new object of the kind will look on that slide (null: on the master or layout being edited) */
  newObjectLook: (slideIndex: number | null, kind: InsertKind) => Promise<ShapeRenderNode | null>
  /** "Set as Default Shape", "Line" or "Text Box": new ones on the slides of its master look like it */
  setObjectDefault: (slideIndex: number, sourceId: string) => Promise<boolean>
  /** A new equation, typed as LaTeX, in a text box of its own */
  insertEquation: (op: InsertEquationOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** The LaTeX of an equation; null for one this app can show and not write back */
  equationLatex: (at: EquationRef) => Promise<string | null>
  deleteElement: (op: DeleteElementOp) => Promise<RenderSlide | null>
  /** Multi-selection delete in one undo step */
  deleteElements: (op: DeleteElementsOp) => Promise<RenderSlide | null>
  addSlide: (op: AddSlideOp) => Promise<(SlideUpdate & { index: number }) | null>
  /** New blank page (reuses slide sourceIndex's layout, content empty) */
  addBlankSlide: (op: AddBlankSlideOp) => Promise<(SlideUpdate & { index: number }) | null>
  /** Copy slides onto the app-wide slide clipboard, so another open deck can paste them */
  copySlides: (op: CopySlidesOp) => Promise<boolean>
  /** Paste the clipboard slides after afterIndex (mode: destination theme / source formatting / picture); index = first pasted slide, count = slides inserted */
  pasteSlide: (op: PasteSlideOp) => Promise<PasteSlideResult | null>
  /** Redo the just-completed paste with another mode; null when anything else touched the deck since */
  repasteSlide: (op: RepasteSlideOp) => Promise<PasteSlideResult | null>
  /** Is there a slide on the clipboard? (drives the Paste Slide menu item) */
  hasSlideClipboard: () => Promise<boolean>
  /** Is there anything a paste would act on (internal elements/slide, or external image/text)? Drives the Paste menu item */
  clipboardProbe: () => Promise<boolean>
  /** Delete a slide (refused when only one page remains); returns a partial update */
  deleteSlide: (slideIndex: number) => Promise<SlideUpdate | null>
  /** Delete a thumbnail selection in one undo step; returns a partial update */
  deleteSlides: (op: DeleteSlidesOp) => Promise<SlideUpdate | null>
  /** Duplicate a thumbnail selection in one undo step; index = first copy */
  duplicateSlides: (op: DuplicateSlidesOp) => Promise<(SlideUpdate & { index: number }) | null>
  /** Bring element to front/back or move one layer forward/backward */
  reorderElement: (op: ReorderElementOp) => Promise<RenderSlide | null>
  /** Selection Pane eye: hide/show a top-level element (the slide is reparsed: all element ids change) */
  /** The objects of a slide for the Selection Pane, frontmost first */
  listObjects: (slideIndex: number) => Promise<SlideObjectRow[]>
  /** The edits of the Selection Pane and Lock; each is one undo step, and renews every id of the slide */
  setObjectsHidden: (op: SetObjectsHiddenOp) => Promise<RenderSlide | null>
  setObjectsLocked: (op: SetObjectsLockedOp) => Promise<RenderSlide | null>
  moveObject: (op: MoveObjectOp) => Promise<RenderSlide | null>
  editGroupMember: (
    op: EditGroupMemberOp,
  ) => Promise<{ slide: RenderSlide; groupId: string } | null>
  /** Selection Pane rename (<p:cNvPr name>) */
  setElementName: (op: {
    slideIndex: number
    sourceId: string
    name: string
  }) => Promise<RenderSlide | null>
  /** Table cell text edit */
  editTableCell: (op: EditTableCellOp) => Promise<RenderSlide | null>
  /** Row/column insert/delete (tables with merged cells refused, returns null); ids change after reparse, requiring a whole-page replace and reselect */
  tableStructure: (
    op: TableStructureIpcOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** A command on a table: its ops run in order and are one undo step. The table may have another id then */
  editTable: (op: {
    slideIndex: number
    sourceId: string
    ops: TableOp[]
  }) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** A table drawn as a frame (EMU): one cell in the lines of the pen */
  drawTable: (op: {
    slideIndex: number
    offset: { x: number; y: number; cx: number; cy: number }
    pen: TablePenPatch
  }) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** Makes a column as wide as its longest line; null when there is no text in it */
  fitTableColumn: (op: {
    slideIndex: number
    sourceId: string
    col: number
  }) => Promise<RenderSlide | null>
  /** The built-in table styles as a table on that slide is drawn with them, in the order of the gallery */
  tableStyleSamples: (op: {
    slideIndex: number
    flags: TableStyleFlags
  }) => Promise<TableStyleSample[]>
  /** Drag-resize row height (element id stable) */
  setTableRowHeight: (op: SetTableRowHeightOp) => Promise<RenderSlide | null>
  setTableCellAnchor: (op: SetTableCellAnchorOp) => Promise<RenderSlide | null>
  /** Text direction of the cells given, in one undo step */
  setTableCellVert: (op: {
    slideIndex: number
    sourceId: string
    cells: Array<{ row: number; col: number }>
    vert: TextVert
  }) => Promise<RenderSlide | null>
  editFill: (op: EditFillOp) => Promise<RenderSlide | null>
  editStroke: (op: EditStrokeOp) => Promise<RenderSlide | null>
  /** Mirror selected elements horizontally/vertically */
  flipElements: (op: FlipElementOp) => Promise<RenderSlide | null>
  /** Returns the affected slides and their order */
  editBackground: (op: EditBackgroundOp) => Promise<SlideUpdate | null>
  /** Show the system image picker and return the file's bytes (for Replace Picture); cancel returns null */
  pickPictureFile: () => Promise<{ base64: string; ext: string } | null>
  /** Show the system image picker and insert into the current page; returns the updated page + new element id, cancel returns null, undecodable format returns the error */
  insertImage: (
    slideIndex: number,
    fitWidthPx: number,
  ) => Promise<
    { slide: RenderSlide; sourceId: string } | { error: 'unsupported'; ext: string } | null
  >
  /** Copy elements to the in-app clipboard; returns the number actually copied */
  copyElements: (op: CopyElementsOp) => Promise<number>
  /** Add the renderer's PNG to the matching current element copy for external applications. */
  copyElementsImage: (clipboardToken: string, pngBase64: string) => Promise<boolean>
  /** Paste; empty clipboard or failure returns null. Note the whole page's element ids update, requiring a whole-page replace */
  pasteElements: (
    op: PasteElementsOp,
  ) => Promise<{ slide: RenderSlide; sourceIds: string[] } | null>
  duplicateElements: (
    op: DuplicateElementsOp,
  ) => Promise<{ slide: RenderSlide; sourceIds: string[] } | null>
  addTable: (op: AddTableOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** Freehand ink stroke commit (one picture element per stroke); returns the updated page + new element id */
  addInk: (op: AddInkOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  replaceInk: (op: ReplaceInkOp) => Promise<RenderSlide | null>
  /** Insert a chart (writes the chart part + graphicFrame); returns the updated page + new element id */
  addChart: (op: AddChartOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  addSmartArt: (op: AddSmartArtOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** Convert to SmartArt: the text shape becomes a diagram of that layout, in its place */
  convertToSmartArt: (op: {
    slideIndex: number
    sourceId: string
    layout: AddSmartArtOp['layout']
  }) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** the slide is reparsed: `sourceId` is the id of the diagram, or of what it was converted to; `node` is where the item acted on is */
  smartArtEdit: (
    op: SmartArtEditOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string; node?: number[] } | null>
  /** Insert a renderer-generated bitmap (rasterized icon library etc.) */
  addImageBytes: (
    op: AddImageBytesOp,
  ) => Promise<
    { slide: RenderSlide; sourceId: string } | { error: 'unsupported'; ext: string } | null
  >
  /** Swap a picture's backing image in place (frame/z-order/effects survive) */
  replacePictureBytes: (
    op: ReplacePictureBytesOp,
  ) => Promise<RenderSlide | { error: 'unsupported'; ext: string } | null>
  /** Show the system dialog to pick a video/audio file and embed it into the current page */
  insertMedia: (
    slideIndex: number,
    kind: 'video' | 'audio',
    fitWidthPx: number,
  ) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** Insert renderer-recorded or dropped media; placed centered on the slide or the drop point */
  addMediaBytes: (op: AddMediaBytesOp) => Promise<AddMediaResult | null>
  /** Read an audio/video element's media data (double-click playback); embedded media converts to dataUrl, external links return as-is */
  getMediaData: (slideIndex: number, sourceId: string) => Promise<MediaData | null>
  getMediaPlayback: (slideIndex: number, sourceId: string) => Promise<MediaPlaybackInfo | null>
  setMediaPlayback: (op: SetMediaPlaybackOp) => Promise<boolean>
  /** "Save Media as": asks where, and writes the file the deck holds */
  saveMedia: (slideIndex: number, sourceId: string) => Promise<SaveMediaResult>
  /** Show a dialog to pick a file with a 3D model in it */
  pickModel3d: () => Promise<PickedModel3d | null>
  addModel3d: (op: AddModel3dOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** The .glb of a 3D model */
  getModel3dData: (slideIndex: number, sourceId: string) => Promise<Uint8Array | null>
  getModel3dState: (slideIndex: number, sourceId: string) => Promise<Model3dState | null>
  setModel3dView: (op: SetModel3dViewOp) => Promise<RenderSlide | null>
  /** Insert > Screenshot: what the OS lets us capture (this window left out) */
  screenSources: () => Promise<{ status: 'ok' | 'denied'; sources: ScreenSourceInfo[] }>
  /** One of them at its full size; `hideWindow`: this window steps aside for it */
  captureScreenSource: (op: {
    id: string
    hideWindow?: boolean
  }) => Promise<{ base64: string; width: number; height: number } | null>
  /** Set/clear an element hyperlink; the whole page's element ids update, requiring a whole-page replace and clearing the selection */
  setLink: (op: SetLinkOp) => Promise<RenderSlide | null>
  /** Read the element's current hyperlink (dialog echo) */
  getLink: (slideIndex: number, sourceId: string) => Promise<LinkTargetOp | null>
  /** All element hyperlinks on a slide (groups included) — slideshow click hit-testing */
  getSlideLinks: (slideIndex: number) => Promise<Array<{ sourceId: string; target: LinkTargetOp }>>
  /** Run-level hyperlinks on a slide (resolved live); keyed by element + paragraph + run indexes */
  getRunLinks: (
    slideIndex: number,
  ) => Promise<
    Array<{ sourceId: string; paraIndex: number; runIndex: number; target: LinkTargetOp }>
  >
  /** Apply header/footer to all pages; returns the full RenderSlide set */
  applyHeaderFooter: (op: HeaderFooterOp) => Promise<RenderSlide[] | null>
  /** Current page footer state (dialog echo) */
  getHeaderFooter: (
    slideIndex: number,
  ) => Promise<{ footer: string | null; slideNum: boolean; date: string | null }>
  /** Apply a theme (color/font scheme + per-page background); returns the reparsed full RenderSlide set, null = no-op, { error } = failed (state rolled back) */
  applyTheme: (op: ApplyThemeOp) => Promise<RenderSlide[] | { error: string } | null>
  /** The fonts Replace Fonts lists: those the deck's text names */
  listReplaceableFonts: () => Promise<string[]>
  replaceFont: (op: ReplaceFontOp) => Promise<RenderSlide[] | { error: string } | null>
  /** Set the transition effect (takes effect in PowerPoint shows of the saved pptx); returns success */
  setTransition: (op: SetTransitionOp) => Promise<boolean>
  /** The current page's transition with its options (echoed on page switch) */
  getTransitionInfo: (slideIndex: number) => Promise<TransitionInfo>
  setTransitionOptions: (op: SetTransitionOptionsOp) => Promise<boolean>
  setTransitionSound: (op: SetTransitionSoundOp) => Promise<boolean>
  /** Other Sound…: a WAV file the user picks; null when the dialog is cancelled */
  pickSoundFile: (title: string) => Promise<{ name: string; wavBase64: string } | null>
  /** Give every other slide the transition, direction, duration and advance settings of one slide, in one undo step; false when no slide was changed */
  applyTransitionToAll: (slideIndex: number) => Promise<boolean>
  /** Every page's transition, sound and advance settings, for a show */
  getShowTimings: () => Promise<ShowTiming[]>
  /** Export as Video: asks where, and opens the file; null when nothing was picked */
  videoFileOpen: (defaultName: string) => Promise<{ id: number; path: string } | null>
  videoFileWrite: (op: VideoFileWrite) => Promise<void>
  /** `keep` gives the finished video the name picked; without it nothing is left of it */
  videoFileClose: (id: number, keep: boolean) => Promise<void>
  /** Keeps a recorded show: each slide's narration and its time, in one undo step */
  saveRecording: (op: SaveRecordingOp) => Promise<RenderSlide[] | null>
  clearNarration: (slideIndexes: number[]) => Promise<RenderSlide[] | null>
  /** Whether this page may open the microphone; it may until `microphoneDone` */
  microphoneAccess: () => Promise<boolean>
  microphoneDone: () => void
  /** The file's own show settings; null without a document */
  getShowSetup: () => Promise<DeckShowSetup | null>
  /** False when the file already says this */
  setShowSetup: (setup: DeckShowSetup) => Promise<boolean>
  getCustomShows: () => Promise<StoredCustomShow[]>
  /** Action Settings of an object; `groupId` is the top-level group it is a member of */
  getActions: (slideIndex: number, sourceId: string, groupId?: string) => Promise<ObjectActions>
  /** The object's id may change: the answer carries the ones it has now */
  setActions: (
    op: SetActionsOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string; groupId?: string } | null>
  getSlideActions: (slideIndex: number) => Promise<SlideActions[]>
  getActionSoundUrl: (slideIndex: number, rId: string) => Promise<string | null>
  pickActionFile: (
    kind: 'file' | 'presentation',
    labels: { title: string; filter: string },
  ) => Promise<ActionFilePick | null>
  /** Asks, then opens the file an action names in the system's app for it */
  openActionFile: (target: string, labels: ActionFileLabels) => Promise<boolean>
  setCustomShows: (shows: StoredCustomShow[]) => Promise<boolean>
  /** Ink kept from a show: one undo step; resolves to every slide drawn anew */
  addInkToSlides: (op: AddInkToSlidesOp) => Promise<RenderSlide[] | null>
  /** the slide's transition sound as a data URL for the show; null when it has none */
  getTransitionSoundUrl: (slideIndex: number) => Promise<string | null>
  /** The sound an effect of the slide plays, by its relationship id, as a data URL */
  getEffectSoundUrl: (slideIndex: number, rId: string) => Promise<string | null>
  /** Batch-write each page's auto-advance time (rehearsal timing save; the saved pptx auto-advances in PowerPoint shows); returns success */
  setAdvanceTimes: (op: SetAdvanceTimesOp) => Promise<boolean>
  /** The current page's animation list (read by the Animations tab / during shows) */
  getAnimations: (slideIndex: number) => Promise<AnimationItem[]>
  /** A list as it would play on the page, with what the main process works out for it; nothing is saved */
  previewAnimations: (op: SetAnimationsOp) => Promise<AnimationItem[]>
  /** Morph pairing keys of the current page's elements (matched against same-name/same-id elements on the previous page during morph tweening) */
  getShapeKeys: (slideIndex: number) => Promise<ShapeKey[]>
  /** Overwrite-set the whole page's animation list (takes effect in PowerPoint shows of the saved pptx); returns success */
  setAnimations: (op: SetAnimationsOp) => Promise<boolean>
  /** Hide/unhide a slide; returns the updated page's RenderSlide (hidden flag), null on failure */
  setSlideHidden: (op: SetSlideHiddenOp) => Promise<RenderSlide | null>
  /** Hide/unhide a thumbnail selection in one undo step; returns a partial update */
  setSlidesHidden: (op: SetSlidesHiddenOp) => Promise<SlideUpdate | null>
  /** The current document's section list ([] when there are no sections) */
  getSections: () => Promise<SectionInfo[]>
  /** Overwrite-write the section structure; returns the updated section list */
  setSections: (sections: SectionInfo[]) => Promise<SectionInfo[] | null>
  /** Add a section before the given page; returns the updated section list, null on failure */
  addSection: (op: AddSectionOp) => Promise<SectionInfo[] | null>
  renameSection: (op: RenameSectionOp) => Promise<SectionInfo[] | null>
  /** Delete a section (keeping slides; pages merge into the adjacent section) */
  removeSection: (op: RemoveSectionOp) => Promise<SectionInfo[] | null>
  /** Delete the section header and every slide in it (one undo step); null when it would empty the deck */
  removeSectionSlides: (
    op: RemoveSectionSlidesOp,
  ) => Promise<(SlideUpdate & { sections: SectionInfo[] }) | null>
  /** Move a whole section up/down; slide order changes, returns a partial update and section list */
  moveSection: (op: MoveSectionOp) => Promise<(SlideUpdate & { sections: SectionInfo[] }) | null>
  /** Drag to reorder slides; returns a partial update and section list, null on failure */
  moveSlide: (op: MoveSlideOp) => Promise<(SlideUpdate & { sections: SectionInfo[] }) | null>
  /** Drag-reorder a thumbnail selection as one undo step */
  moveSlides: (op: MoveSlidesOp) => Promise<(SlideUpdate & { sections: SectionInfo[] }) | null>
  /** Plain text of the current page's speaker notes ('' when there are none) */
  getNotes: (slideIndex: number) => Promise<string>
  /** Overwrite-write notes (into the pptx's notesSlide part); returns success */
  setNotes: (op: SetNotesOp) => Promise<boolean>
  /** All comments on a page (in add order) */
  getComments: (slideIndex: number) => Promise<PaneComment[]>
  /** Every page's comments in deck order (one array per slide, empty included; hidden slides too) */
  getAllComments: () => Promise<SlideComment[][]>
  /** Add a comment; returns the page's updated comment list, null on failure */
  addComment: (op: AddCommentOp) => Promise<PaneComment[] | null>
  resolveComment: (op: ResolveCommentOp) => Promise<PaneComment[] | null>
  /** Delete a comment; returns the page's updated comment list, null on failure */
  deleteComment: (op: DeleteCommentOp) => Promise<PaneComment[] | null>
  accessibilityFacts: () => Promise<AccessibilityFacts | null>
  /** Review > Compare: asks for the other deck; null when none was picked */
  comparePick: () => Promise<CompareOpened | null>
  /** The same with an earlier version of this deck */
  compareBytes: (bytes: Uint8Array, name: string) => Promise<CompareOpened | null>
  /** What the two have differently now */
  compareRead: () => Promise<DeckComparison | null>
  /** A slide of the other deck */
  compareSlide: (index: number) => Promise<RenderSlide | null>
  /** Null when the deck changed since the comparison was read, or nothing could be taken */
  compareTake: (op: CompareTakeOp) => Promise<CompareTaken | null>
  compareEnd: () => Promise<void>
  addTitle: (op: AddTitleOp) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** System clipboard while text-editing (webContents.cut/copy/paste, for menu command echo) */
  nativeClipboard: (op: NativeClipboardOp) => Promise<void>
  /** Nestable history transaction; all edits between begin/end become one undo step.
      The outermost end registers an AI rollback point and returns its id (null when nothing changed). */
  beginHistoryBatch: () => Promise<boolean>
  endHistoryBatch: () => Promise<number | null>
  /** Apply an edit script's collected primitives as ONE atomic op transaction (the executor rolls back on any failure); returns the rebuilt slide or a guided error */
  applyEditScript: (
    op: ApplyEditScriptOp,
  ) => Promise<{ slide: RenderSlide } | { error: string } | null>
  /** AI batch surface: apply raw ops as one transaction (atomic/per_op, dry-run supported) */
  applyTxn: (op: ApplyTxnOp) => Promise<ApplyTxnResult | null>
  /** Roll the deck back to an AI rollback point; returns the restored full RenderSlide array, null when the id is unknown */
  aiSnapshotRestore: (id: number) => Promise<RenderSlide[] | null>
  /** The given AI rollback points that are still kept (the ring drops the oldest) */
  aiSnapshotAlive: (ids: number[]) => Promise<number[]>
  /** Undo/redo (main-process snapshot history): returns the restored full RenderSlide array, null when nothing to undo */
  undo: () => Promise<RenderSlide[] | null>
  redo: () => Promise<RenderSlide[] | null>
  /** What is shown and picked from now on: the next edit is made on it */
  noteView: (view: DeckView) => void
  /** After undo or redo: what the edit undone or redone was made on */
  historyView: () => Promise<DeckView | null>
  // slides: after saving, the main process reopens the file (clears dirty + refreshes byte
  // anchors) and all element ids update; the renderer must replace its RenderSlide with this,
  // or old sourceIds dangle and later edits silently fail
  /** Chart edit (charts created by this app, rebuilds the chart part); returns the updated page */
  /** sourceId: the chart's new element id after reparse (the renderer uses it to keep the selection), null on error; groupId: its group's new id when it is a member */
  editChart: (
    op: EditChartOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string | null; groupId?: string } | null>
  /** Theme-derived chart color schemes (colorful + mono gradients; pass key to EditChartOp.colorScheme) */
  getChartColorSchemes: () => Promise<Array<{
    key: string
    label: string
    colors: string[]
  }> | null>
  /** Read the chart's current data (dialog echo) */
  getChartData: (
    slideIndex: number,
    sourceId: string,
    groupId?: string,
  ) => Promise<{
    kind: string
    title: string
    categories: string[]
    series: Array<{ name: string; values: Array<number | null> }>
    seriesColors: Array<string | undefined>
    pointColors: Array<Array<string | undefined> | undefined>
    /** Rows of `series` that hold a bubble series' sizes */
    sizeRows: number[]
    /** 3-D columns and bars: the solid each series is drawn as */
    seriesShapes?: Array<
      'box' | 'cylinder' | 'cone' | 'coneToMax' | 'pyramid' | 'pyramidToMax' | null
    >
  } | null>
  /** Export as images: shows the directory picker dialog, cancel returns null */
  pickExportDir: () => Promise<string | null>
  /** Write each page PNG to disk as <baseName>-01.png …; returns the written paths */
  exportImages: (op: ExportImagesOp) => Promise<ExportImagesResult>
  /** Export as PDF: shows the save dialog for the target path, cancel returns null */
  pickExportPdfPath: (defaultName: string) => Promise<string | null>
  /** Save as Picture: save dialog + write of the selection PNG */
  savePicture: (op: SavePictureOp) => Promise<SavePictureResult>
  /** Main process printToPDF via a hidden window, written to disk */
  exportPdf: (op: ExportPdfOp) => Promise<ExportPdfResult>
  /** Print (system dialog; cancel counts as ok=false without an error) */
  printSlides: (op: PrintSlidesOp) => Promise<{ ok: boolean; error?: string }>
  /** Advanced print (decision 0141): the print op is the job, arranged by the shared layout */
  printLayout: PrintLayoutBridge<PrintSlidesOp>
  /** Save the deck in place. auto marks the AutoSave timer's own pass: while a
   *  sibling split-view copy moved the disk past this one, an auto save defers
   *  silently (`reason: 'external-modified'`) where a user's save asks first. */
  save: (auto?: boolean) => Promise<{
    ok: boolean
    path?: string
    error?: string
    reason?: 'external-modified'
    /** edits made while the file was written, or a password change left out, are still unsaved */
    dirty?: boolean
    slides?: RenderSlide[]
  }>
  /**
   * Save As. Picking a copy format (PDF, PNG per slide) writes nothing and
   * returns `ok: false` with `exportAs` and the picked `path`: the renderer
   * runs that export, and the deck keeps its path and unsaved state.
   */
  saveAs: (defaultName: string) => Promise<{
    ok: boolean
    path?: string
    error?: string
    slides?: RenderSlide[]
    exportAs?: 'pdf' | 'png'
    /** as in `save` */
    dirty?: boolean
  }>
  /**
   * Project folders (spec 6): an untitled deck whose handed-over run ended well
   * is saved into its panel's project. The main process picks the folder and a
   * free name; `skipped` when there is no project (nothing written), `error`
   * when the project folder refused the write (the deck stays untitled).
   */
  saveIntoProject?: () => Promise<{
    ok: boolean
    path?: string
    error?: string
    skipped?: boolean
    /** as in `save` */
    dirty?: boolean
    slides?: RenderSlide[]
  }>
  /** The close guard chose "Save": the main process asks the renderer to run the full save flow */
  onCloseSaveRequest: (handler: () => void) => () => void
  /** Undo/redo stack occupancy pushed by the main process (drives the QAT button gray states) */
  onHistoryChanged: (handler: (state: { canUndo: boolean; canRedo: boolean }) => void) => () => void
  /** Another window attached to the same file changed the deck (shared session): fresh render state to apply */
  onDeckChanged: (handler: (state: DeckChange) => void) => () => void
  reportCloseSaveResult: (ok: boolean) => void
  /** Mirror the autosave toggle state to the main process: files with it on save silently on close, no dialog */
  setAutoSavePref: (on: boolean) => void
  isDirty: (contentOnly?: boolean) => Promise<boolean>
  passwordStatus: () => Promise<DocumentPasswordStatus | null>
  requestPassword: (value: string | null) => Promise<DocumentPasswordStatus | null>
  getRecentFiles: () => Promise<string[]>
  onMenuCommand: (handler: (command: MenuCommand) => void) => () => void
  onOpened: (handler: (result: OpenResult) => void) => () => void
  /** The file was renamed externally (shell Home list rename) — pushes the new path, the renderer updates the title bar */
  onRenamed: (handler: (newPath: string) => void) => () => void
  getAiSettings: () => Promise<AiSettings>
  setAiSettings: (settings: AiSettings) => Promise<void>
  /** ai-settings.json was rewritten by any renderer; re-read it */
  onAiSettingsChanged: (handler: () => void) => () => void
  /** shell only: switch to Home and open Settings › AI Model (rejects in standalone) */
  openAiModelSettings: () => Promise<void>
  aiStream: (request: AiStreamRequest) => Promise<void>
  aiStreamCancel: (requestId: string) => Promise<void>
  /** Subscription connections (Claude, Codex): statuses, sign-in, install. Every call may reject while no handler is registered — read that as `checking` */
  aiSubscription: SubscriptionApi
  /** What the search/image/media tools can do right now (settings + subscription connections), answered by the slides main process */
  aiToolCapabilities: () => Promise<AiToolCapabilities>
  /** Record a run that ended without a usable reply, for post-mortem (fire-and-forget, never throws) */
  aiLogRunFailure: (entry: AiRunFailure) => Promise<void>
  webSearch: (
    query: string,
    maxResults?: number,
    callId?: string,
  ) => Promise<{
    results: Array<{ title: string; url: string; snippet: string }>
    answer?: string
    method: string
    /** failure reason when method === 'error' */
    error?: string
  }>
  /** Read one web page as text (the shared ai:read-url handler), paged by character offset */
  readUrl: (url: string, offset?: number, callId?: string) => Promise<ReadUrlResult>
  /** Cancel a single in-flight read_url / web_search call without aborting the AI stream */
  cancelToolCall?: (callId: string) => Promise<void>
  imageSearch: (
    query: string,
    maxResults?: number,
  ) => Promise<{
    images: Array<{
      title: string
      imageUrl: string
      sourceUrl: string
      source: string
      width?: number
      height?: number
    }>
    method: string
    /** failure reason when method === 'error' */
    error?: string
  }>
  insertImageUrl: (op: {
    slideIndex: number
    url?: string
    /** raw base64 of a user attachment (attachment:// reference) — no network fetch */
    base64?: string
    ext?: string
    xPx: number
    yPx: number
    wPx: number
    hPx: number
    fitWidthPx: number
  }) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  /** Download a URL and swap it into an existing picture in place (frame/z-order/effects survive) */
  replacePictureUrl: (op: {
    slideIndex: number
    sourceId: string
    url?: string
    /** raw base64 of a user attachment (attachment:// reference) — no network fetch */
    base64?: string
    ext?: string
    keepSrcRect?: boolean
  }) => Promise<RenderSlide | null>
  /** AI image generation/editing, returns the image URL (or an error text when no image route is available) */
  generateImage: (op: {
    prompt: string
    model?: string
    referenceImageUrls?: string[]
    aspectRatio?: string
    imageSize?: string
    transparentBackground?: boolean
  }) => Promise<{
    url?: string
    error?: string
    /** the shared tool's remark for the model (e.g. Codex picked the image model) */
    note?: string
  }>
  /** Media analysis: image/audio/video content understanding, returns analysis text */
  analyzeMedia: (op: {
    mediaUrls: string[]
    requirements: string
  }) => Promise<{ text?: string; error?: string }>
  onAiStream: (handler: (chunk: AiStreamChunk) => void) => () => void
  /** Style Skill sidecar: write styleSkill to a same-named .styleskill.json next to the draft */
  saveStyleSidecar: (data: {
    topic: string
    styleSkill: string
    createdAt: string
  }) => Promise<{ ok: boolean }>
  /** Store styleSkill in userData/style-templates/<name>.json */
  saveStyleTemplate: (
    name: string,
    data: {
      topic: string
      styleSkill: string
      createdAt: string
      /** Deck chrome skeleton extracted at save time (layout-skeleton.ts); absent in older templates */
      layout?: LayoutSkeleton
    },
  ) => Promise<{ ok: boolean; error?: string }>
  /** List saved Style templates */
  listStyleTemplates: () => Promise<Array<{ name: string; topic: string; createdAt: string }>>
  /** Load a given Style template's content */
  loadStyleTemplate: (name: string) => Promise<{
    ok: boolean
    styleSkill?: string
    topic?: string
    layout?: LayoutSkeleton
    error?: string
  }>
  /** The design template remembered for this window's document, on this PC only; null when there is none */
  getTemplateSelection: () => Promise<TemplateSelection | null>
  /** The fonts AI generation uses when the request names none (Settings › General); `lang` picks the default before a choice is stored */
  getAiDefaultFonts?: (lang: string) => Promise<SlidesAiFonts>
  /** Open Settings › General at the AI slide fonts (the shell answers; a standalone app does not) */
  openFontSettings?: () => Promise<void>
  /** Remember a selection for this window's document (null forgets it; malformed input is ignored). Answers with what is stored afterwards */
  setTemplateSelection: (
    selection: TemplateSelectionInput | null,
  ) => Promise<TemplateSelection | null>
  /** New blank page (with a specific layout): inserted after slide sourceIndex, rels pointing at the chosen layout */
  addSlideWithLayout: (
    op: AddSlideWithLayoutOp,
  ) => Promise<(SlideUpdate & { index: number }) | null>
  /** Query the current pptx's slideLayout list (for the new-slide dropdown panel) */
  getLayouts: () => Promise<GetLayoutsResult | null>
  // ── Master edit view ──────────────────────────────────────────────
  /** Enter master view: returns render trees of [master, ...layouts]; items[0] is the current edit target */
  masterEnter: (fitWidthPx: number, view?: MasterViewKind) => Promise<MasterEnterResult | null>
  /** Undo (-1) or redo (1) of what was done in the master views; null when there is nothing */
  masterStep: (by: -1 | 1) => Promise<MasterEnterResult | null>
  masterNudge: (op: MasterNudgeOp) => Promise<RenderSlide | null>
  masterSetPlaceholder: (op: MasterSetPlaceholderOp) => Promise<RenderSlide | null>
  /** Turns the page of notes and handouts, one setting for both */
  masterSetOrientation: (orientation: HandoutSetup['orientation']) => Promise<RenderSlide | null>
  handoutSetup: () => Promise<HandoutSetup | null>
  /** Guides of the open master or layout, and under a layout those of its master */
  masterGuides: () => Promise<{ own: ViewGuide[]; master: ViewGuide[] }>
  masterSetGuides: (guides: ViewGuide[]) => Promise<boolean>
  notesPages: (slideIndexes: number[]) => Promise<NotesPages | null>
  handoutPages: (count: number) => Promise<HandoutPages | null>
  getPageHeaderFooter: () => Promise<PageHeaderFooter | null>
  /** Header & Footer > Notes and Handouts */
  applyPageHeaderFooter: (settings: PageHeaderFooter) => Promise<boolean>
  /** Switch the edit target part (re-parses that part) */
  masterOpen: (partPath: string) => Promise<RenderSlide | null>
  /** Exit master view: returns the full RenderSlide set rebuilt along the new inheritance chain */
  masterClose: () => Promise<RenderSlide[] | null>
  masterEditText: (op: MasterEditTextOp) => Promise<RenderSlide | null>
  masterEditTransform: (op: MasterEditTransformOp) => Promise<RenderSlide | null>
  masterEditFill: (op: MasterEditFillOp) => Promise<RenderSlide | null>
  masterEditStroke: (op: MasterEditStrokeOp) => Promise<RenderSlide | null>
  masterDeleteElement: (op: MasterDeleteElementOp) => Promise<RenderSlide | null>
  masterInsertObject: (
    op: MasterInsertObjectOp,
  ) => Promise<{ slide: RenderSlide; sourceId: string } | null>
  // ── Presenter-view multi-screen show ────────────────────────────────
  /** Enter presenter view: detects multiple displays and opens a fullscreen audience show window on the external screen (sharing this session's document) */
  presenterStart: () => Promise<{ audience: boolean }>
  /** Broadcast show state to the audience window (fire-and-forget) */
  presenterSync: (state: ShowSyncState) => void
  /** Broadcast ink/laser events to the audience window */
  presenterInk: (ev: ShowInkEvent) => void
  /** Swap the displays of the presenter/audience windows; returns false with no audience window or same screen */
  presenterSwap: () => Promise<boolean>
  /** Exit presenter view: close the audience window */
  presenterEnd: () => Promise<void>
  /** Audience window: fetch the presenter's most recent sync state (re-sent when mounting after the broadcast) */
  audienceReady: () => Promise<ShowSyncState | null>
  /** Audience window: send navigation actions back to the presenter */
  audienceNav: (action: AudienceNavAction) => void
  /** Audience window: subscribe to presenter sync state */
  onShowSync: (handler: (state: ShowSyncState) => void) => () => void
  /** Audience window: subscribe to ink/laser events */
  onShowInk: (handler: (ev: ShowInkEvent) => void) => () => void
  /** Presenter: subscribe to navigation actions sent back by the audience window */
  onAudienceNav: (handler: (action: AudienceNavAction) => void) => () => void
  /** Presenter: notified when the external audience window connects or disconnects (display hot-plug) */
  onPresenterAudienceChanged: (handler: (hasAudience: boolean) => void) => () => void
  // ── Generate hand-off (spec 8.5): the request the shell's "make" window left for this new tab ──
  /** Take the request left for this tab, once: null when there is none or it was already taken (a reload) */
  takeGenerateHandoff?: () => Promise<{
    id: string
    /** the request text (the default request when the user wrote none) */
    text: string
    /** the materials to attach, in the order the user listed them */
    materials: Array<{ path: string; name: string }>
    /** optional slides-only toggle (default off): keep slide text brief and put details in speaker notes */
    speakerNotesSeparate?: boolean
  } | null>
  /** A run started in this tab with these attachments; true when it was recorded as the hand-off's start */
  reportGenerateRunStarted?: (attachedPaths: string[]) => Promise<boolean>
  /** The open deck as edited, for a skill's template, and whether it has redaction marks; null without a
   *  deck, or with one of more than `most` bytes */
  templateBytes?: (most?: number) => Promise<{ bytes: Uint8Array; redacted: boolean } | null>
  /** Restore the open deck from a `.pptx` snapshot byte payload (pushes previous state to undo stack) */
  restoreTimelineBytes?: (bytes: Uint8Array) => Promise<RenderSlide[] | null>
}

declare global {
  interface Window {
    slidesApi: SlidesApi
    desktop: DesktopFilesApi
  }
}
