/**
 * Shared pieces of the slides ribbon: the Props contract, common constants,
 * small layout components, and the RibbonTabCtx bundle handed to the
 * extracted tab components.
 */
import {
  useState,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SetStateAction,
} from 'react'
import type {
  MasterViewKind,
  EditChartOp,
  GetLayoutsResult,
  FillSpec,
  InsertKind,
  StrokeEdit,
} from '../../shared/ipc'
import type { ViewRibbon } from '../use-view-tools'
import type { InkPenSettings, InkTool } from '../ink'
import type { EraserKind } from '../ink-erase'
import type { ShowTab } from './RibbonShowTab'
import type { ThemeColorPick, WordArtPreset } from '@genoffice/ui'
import type { ChartPresetDef, IconDef, SmartArtDef } from '../insert-presets'
import type { SmartArtRibbon } from '../use-smartart-tools'
import type { ZoomMode } from '../zoom-actions'
import type { SlideThemePreset } from '../themes'
import type { ShapeStylePreset } from '../shape-styles'
import type { ThemeColorsRibbon } from '../use-theme-colors'
import type { CaseMode } from '../text-case'
import type { MergeMode } from '../merge-shapes'
import type { ParaAlign, ParagraphFormatPatch } from '../style-actions'
import type { PictureRibbon } from '../use-picture-tools'
import type { TextEffectsRibbon } from '../use-text-effects'
import type { MediaRibbon } from '../use-media-tools'
import type { Model3dRibbon } from '../use-model3d'
import type { TableRibbon } from '../use-table-tools'
import type { TextRibbon } from '../use-text-tools'
import type { ChartStyleInfo } from '@genoffice/pptx-render'
import { BUILTIN_FONT_FAMILIES } from '@genoffice/ui'
import type { ContextTabRequest } from './context-tabs'
import type { LineEnds } from './LineEnds'
import type { AnimationsRibbon } from './RibbonAnimationsTab'
import type { TransitionsRibbon } from './RibbonTransitionsTab'
import { useI18n } from '../i18n/locale'
import { layoutLabel } from '../layout-names'

export type InsertDropKey =
  | 'shapes'
  | 'eraser'
  | 'icons'
  | 'chart'
  | 'smartart'
  | 'wordart'
  | 'zoom'
  | 'transMore'
  | 'transOptions'
  | 'animPreview'
  | 'animMore'
  | 'animOptions'
  | 'addanim'
  | 'animTrigger'
  | 'paste'
  | 'bullets'
  | 'numbering'
  | 'lineSpacing'
  | 'textDirection'
  | 'columns'
  | 'alignText'
  | 'find'
  | 'tableStyles'
  | 'tableShading'
  | 'tablePattern'
  | 'textFill'
  | 'textOutline'
  | 'textEffects'
  | 'tableEffects'
  | 'tableBorders'
  | 'tablePen'
  | 'tableSelect'
  | 'tableDelete'
  | 'tableDirection'
  | 'tableMargins'
  | 'picCorrections'
  | 'picColor'
  | 'picArtistic'
  | 'picTransparency'
  | 'picCompress'
  | 'picChange'
  | 'picReset'
  | 'picStyles'
  | 'picBorder'
  | 'picEffects'
  | 'mediaVolume'
  | 'record'
  | 'insertAudio'
  | 'picCrop'
  | 'shapeEffects'
  | 'themeColors'
  | 'convertSmartArt'
  | 'saAddShape'
  | 'saBranch'
  | 'saLayouts'
  | 'model3dViews'
  | 'saColors'
  | 'saStyles'
  | 'saConvert'

export const BIG = 28

export type FormatCmd =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikeThrough'
  | 'superscript'
  | 'subscript'
  | 'removeFormat'
  | 'fontSizeUp'
  | 'fontSizeDown'

/** Format buttons work while editing text; Grow/Shrink also work on selected text boxes without entering them */
export function formatCmdLive(
  cmd: FormatCmd,
  editing: boolean,
  hasTextSelection: boolean,
): boolean {
  return editing || (hasTextSelection && (cmd === 'fontSizeUp' || cmd === 'fontSizeDown'))
}

/** View modes: normal editing / outline / slide sorter / reading view. */
export type SlidesViewMode = 'normal' | 'outline' | 'sorter' | 'notes' | 'reading'

/** Font dropdown candidates: the suite-wide list shared with docs and sheets
 * (Windows + macOS + Noto names; the current font is inserted first when not in the list) */
export const FONT_FAMILIES = BUILTIN_FONT_FAMILIES

/** Font size dropdown candidates (pt): the same ladder grow/shrink font walks */
export { FONT_SIZES } from '@genoffice/pptx-ops/font-size'

/** Font color palette (applied with onMouseDown while editing, so the native picker doesn't steal focus and commit the edit) */
export const TEXT_COLORS = [
  '#000000',
  '#5A5A5A',
  '#FFFFFF',
  '#C43E1C',
  '#E97132',
  '#FFC000',
  '#4EA72E',
  '#0F9ED5',
  '#0A50A1',
  '#7030A0',
]

/** Thin dropdown chevron (replaces the ▾ text glyph) */
export function RbCaret() {
  return (
    <svg
      className="rb-caret"
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5.5 9.25 12 15.75l6.5-6.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Layout candidates with placeholder-sketch previews (new-slide dropdown + layout picker) */
export function LayoutList({
  layouts,
  size,
  onPick,
}: {
  layouts: GetLayoutsResult['layouts'] | null
  size: GetLayoutsResult['size'] | null
  onPick: (path: string) => void
}) {
  const { t } = useI18n()
  const W = 120
  const H = 68 // preview box (px)
  const cx = size?.cx || 9144000
  const cy = size?.cy || 5143500
  const list = layouts ?? []
  return (
    <div className="rb-layout-list">
      {list.map((lay) => {
        const name = layoutLabel(lay.name, t)
        return (
          <button
            key={lay.path}
            className="rb-layout-item"
            onClick={() => onPick(lay.path)}
            data-tip={name}
          >
            <div className="rb-layout-preview">
              {lay.placeholders.map((ph, i) => (
                <div
                  key={i}
                  className="rb-layout-ph"
                  style={{
                    left: Math.round((ph.x / cx) * W),
                    top: Math.round((ph.y / cy) * H),
                    width: Math.max(8, Math.round((ph.cx / cx) * W)),
                    height: Math.max(6, Math.round((ph.cy / cy) * H)),
                  }}
                >
                  <span>
                    {ph.type === 'title' || ph.type === 'ctrTitle'
                      ? 'T'
                      : ph.type === 'body' || ph.type === 'obj'
                        ? '≡'
                        : ''}
                  </span>
                </div>
              ))}
            </div>
            <div className="rb-layout-name">{name}</div>
          </button>
        )
      })}
      {list.length === 0 && <div className="rb-layout-empty">{t('ribbonNoLayouts')}</div>}
    </div>
  )
}

/** Every ribbon popup that participates in "one popup at a time". */
export type RibbonPanelKey =
  | 'file'
  | 'color'
  | 'font'
  | 'size'
  | 'layoutPick'
  | 'slideSize'
  | 'pictureBorder'
  | 'changeShape'
  | 'shapeStyle'
  | 'shapeFill'
  | 'table'
  | 'layout'
  | 'translate'
  | 'arrange'
  | 'case'
  | 'highlight'
  | 'spacing'
  | 'merge'
  | 'insert'
  | 'chart'
  | 'collapse'
  | 'pen'
  | 'slideShow'

/** Ribbon popups are mutually exclusive: a trigger closes every sibling popup
 *  on mousedown, before its own click-toggle runs. A trigger rendered inside
 *  another popup (the flyout of a folded group) keeps its anchor open —
 *  closing it would unmount the popup being opened. */
export function closeSiblingPanels(
  e: ReactMouseEvent<HTMLElement>,
  closePanels: (keep: RibbonPanelKey[]) => void,
  own: RibbonPanelKey,
): void {
  const nested = e.currentTarget.closest('.rb-drop') != null
  closePanels(nested ? [own, 'collapse'] : [own])
}

/** How a group folds into one button on a narrow window: see COLLAPSE_ORDER in Ribbon.tsx. */
interface Folding {
  collapsed: boolean
  open: boolean
  onToggle: () => void
  icon: ReactNode
  /** its buttons do one thing and are done, so picking one closes the flyout */
  once?: boolean
}

export const folding = (
  rb: RibbonTabCtx,
  groupId: string,
  icon: ReactNode,
  once = false,
): Folding => ({
  collapsed: rb.collapsedGroups.includes(groupId),
  open: rb.collapseOpen === groupId,
  onToggle: () => {
    rb.closePanels(['collapse'])
    rb.setCollapseOpen((v) => (v === groupId ? null : groupId))
  },
  icon,
  once,
})

export function Group({
  label,
  children,
  groupId,
  inText,
  collapse,
}: {
  label: string
  children: ReactNode
  /** identity for width measurement + collapse bookkeeping */
  groupId?: string
  /** what is in it is for the text being edited, which stays open whatever in here is pressed */
  inText?: boolean
  /** present on collapsible groups; `collapsed` switches to the dropdown form */
  collapse?: Folding
}) {
  const keepEdit = inText ? { 'data-keep-edit': '' } : {}
  if (collapse?.collapsed) {
    return (
      <div className="ribbon-group" data-rbgroup={groupId} {...keepEdit}>
        <div className="ribbon-group-items">
          <div className="rb-drop-wrap">
            <button
              className={`rb-big ${collapse.open ? 'active' : ''}`}
              data-rb-fold=""
              data-tip={label}
              onMouseDown={(e) => {
                // the text being typed keeps the caret, for the tools in the flyout
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={collapse.onToggle}
            >
              <span className="rb-big-icon">
                {collapse.icon}
                <RbCaret />
              </span>
              <span>{label}</span>
            </button>
            {collapse.open && (
              <div
                className="rb-drop rb-collapse-panel"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  const picked = (e.target as HTMLElement).closest('button')
                  // but for a button that opens a list of its own, or sets one up
                  if (collapse.once && picked && !picked.matches('.rb-drop-wrap > *, .rb-swatch'))
                    collapse.onToggle()
                }}
              >
                {children}
              </div>
            )}
          </div>
        </div>
        <div className="ribbon-group-label">{label}</div>
      </div>
    )
  }
  return (
    <div className="ribbon-group" data-rbgroup={groupId} {...keepEdit}>
      <div className="ribbon-group-items">{children}</div>
      <div className="ribbon-group-label">{label}</div>
    </div>
  )
}

/** Checkbox row for toggle commands (View tab's Show group) */
export function RbCheck({
  label,
  on,
  disabled,
  title,
  onClick,
}: {
  label: string
  on: boolean
  disabled?: boolean
  title?: string
  onClick: () => void
}) {
  return (
    <button
      className={`rb-check${on ? ' on' : ''}`}
      disabled={disabled}
      data-tip={title}
      onClick={onClick}
    >
      <span className="rb-check-box">
        {on && (
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M5 12.4 10 17.4l9-10.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      <span>{label}</span>
    </button>
  )
}

/** A time in seconds, taken when the field is left or Enter is pressed; blank for no one value. */
export function SecondsInput({
  ms,
  step,
  disabled,
  label,
  onCommit,
}: {
  ms: number | null
  step: number
  disabled?: boolean
  label?: string
  onCommit: (ms: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft == null) return
    const typed = Math.round(parseFloat(draft.replace(',', '.')) * 1000)
    setDraft(null)
    if (Number.isFinite(typed) && Math.max(0, typed) !== ms) onCommit(Math.max(0, typed))
  }
  return (
    <input
      type="number"
      min={0}
      step={step}
      disabled={disabled}
      aria-label={label}
      data-tip={label}
      value={draft ?? (ms == null ? '' : (ms / 1000).toFixed(2))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

/** The fewest cards a gallery shows before it folds into one button */
const STRIP_LEAST = 3

/**
 * A gallery on the ribbon: its first few as cards, with the one in use always among them, and at
 * their end a button that opens all of it. On a narrow window it shows fewer (gallery-fit.ts), then
 * folds into one button.
 */
export function GalleryStrip<K extends string>({
  rb,
  groupId,
  label,
  moreLabel,
  dropKey,
  icon,
  lead,
  disabled,
  items,
  current,
  shown,
  card,
  all,
}: {
  rb: RibbonTabCtx
  groupId: string
  label: string
  moreLabel: string
  dropKey: InsertDropKey
  /** Stands for the gallery once it is folded */
  icon: ReactNode
  /** A control of the group that goes before the gallery */
  lead?: ReactNode
  disabled: boolean
  items: readonly K[]
  current: K | null
  shown: number
  card: (item: K) => ReactNode
  all: ReactNode
}) {
  const { closePanels, insertDrop, setInsertDrop } = rb
  const strip = items.slice(0, shown)
  if (current != null && !strip.includes(current)) strip[strip.length - 1] = current
  const fold = folding(rb, groupId, icon)
  return (
    <Group label={label} groupId={groupId} collapse={fold}>
      {lead}
      {fold.collapsed ? (
        all
      ) : (
        <>
          <div className="rb-strip" data-fit-gallery={STRIP_LEAST}>
            {strip.map(card)}
          </div>
          <div className="rb-drop-wrap">
            <button
              className={`rb-split-more${insertDrop === dropKey ? ' active' : ''}`}
              disabled={disabled}
              aria-label={moreLabel}
              data-tip={moreLabel}
              onMouseDown={(e) => {
                e.stopPropagation()
                closeSiblingPanels(e, closePanels, 'insert')
              }}
              onClick={() => setInsertDrop((v) => (v === dropKey ? null : dropKey))}
            >
              <RbCaret />
            </button>
            {insertDrop === dropKey && (
              <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
                {all}
              </div>
            )}
          </div>
        </>
      )}
    </Group>
  )
}

export interface Props {
  hasDoc: boolean
  /** True when no slide has real content — the one-click AI actions grey out then */
  deckEmpty: boolean
  /** Undo/redo stack occupancy (pushed from the main process): the QAT buttons grey out when empty */
  canUndo: boolean
  canRedo: boolean
  /** Open file name (shown on the right of the tab row; the title bar row was removed) */
  dirty: boolean
  editing: boolean
  autoSave: boolean
  onAutoSaveChange: (on: boolean) => void
  onOpen: () => void
  onSave: () => void
  onUndo: () => void
  onRedo: () => void
  onSaveAs: () => void
  onOpenPassword: () => void
  /** Review > Language: the language the text is marked as */
  onOpenLanguage: () => void
  /** Export as PDF (hidden slides skipped) */
  onExportPdf: () => void
  onExportVideo: () => void
  onPrint: (initialDestination?: string) => void
  onQuickPrint?: (printerLabel: string) => void | Promise<void>
  listPrinters?: () => Promise<readonly import('@genoffice/ui').PrintPrinterInfo[]>
  quickPrintPrefStore?: import('@genoffice/ui').QuickPrintPrefStore
  getPrintPageCount?: () => number | null | Promise<number | null>
  onQuickPrintNotice?: (message: string) => void
  /** Export as images (one PNG per page, hidden slides skipped) */
  onExportImages: () => void
  /** Export as images (one JPG per page, hidden slides skipped) */
  onExportImagesJpg: () => void
  onFormat: (cmd: FormatCmd) => void
  zoom: number
  onZoom: (z: number | ((current: number) => number)) => void
  showThumbs: boolean
  onToggleThumbs: () => void
  /** AI is turned on in Settings; off, the AI buttons are not drawn */
  aiOn: boolean
  aiOpen: boolean
  onToggleAi: () => void
  /** Push a preset instruction to the AI panel and expand it (autoRun executes immediately) */
  /** slideShot: attach the current slide's rendering so the model sees the page (AI Beautify) */
  onAiPreset: (text: string, opts?: { slideShot?: boolean }) => void
  /** Shape gallery / Text Box pick: enter canvas draw mode (crosshair; click = default size, drag = custom, Esc cancels) */
  onPickShape: (kind: InsertKind) => void
  /** Open the image picker dialog and insert into the current page */
  onInsertImage: () => void
  /** Open the format-background pane (solid/gradient/picture background, hide background graphics, apply to all, reset) */
  onFormatBackground: () => void
  /** Apply a built-in theme (colors + font scheme, applied to all pages) */
  onApplyTheme: (preset: SlideThemePreset) => void
  /** Design > Colors */
  themeColors: ThemeColorsRibbon
  /** New blank slide (inherits the current page's layout background, empty content) */
  onAddSlide: () => void
  /** New slide with a given layout */
  onAddSlideWithLayout: (layoutPath: string) => void
  /** Add a section (before the current page, modeled on PowerPoint Home tab "Section") */
  onAddSection: () => void
  /** The current pptx's layout list (null = not loaded) */
  layouts: GetLayoutsResult['layouts'] | null
  /** Slide size (EMU) for normalizing layout previews */
  layoutSize: GetLayoutsResult['size'] | null
  formatOpen: boolean
  onToggleFormat: () => void
  /** Selection pane (right side): every element of the slide, front to back */
  selectionPaneOpen?: boolean
  /** the search of commands, when nothing of the ribbon was meant: `text` goes in the box of the AI panel */
  onAskAi: (text: string) => void
  /** a word in the status line */
  onStatus: (text: string) => void
  onToggleSelectionPane?: () => void
  /** Change case of the selected text (editing) or of every run of the selected boxes */
  onChangeCase?: (mode: CaseMode) => void
  /** Text highlight (#RRGGBB, null = none) on the selection or the selected boxes */
  onHighlight?: (hex: string | null) => void
  /** Character spacing in points (0 = normal) on the selection or the selected boxes */
  onLetterSpacing?: (pt: number) => void
  hasSelection: boolean
  /** Whether the selection contains text-capable elements (text boxes/shapes/tables): font group availability outside editing (pictures/charts etc. grayed) */
  hasTextSelection: boolean
  canPaste: boolean
  onCopy: () => void
  onCut: () => void
  onPaste: () => void
  /** Format painter: whether a format has been copied */
  hasBrushFormat: boolean
  /** Format painter current mode (null=inactive; 'once'=single; 'continuous'=continuous) */
  brushMode: 'once' | 'continuous' | null
  /** Format painter button single click */
  onFormatBrushClick: () => void
  /** Format painter button double click (enters continuous mode) */
  onFormatBrushDoubleClick: () => void
  /** Editing: selection font color (execCommand) */
  onTextColor: (hex: string, theme?: ThemeColorPick) => void
  /** Font group display: font/size of the current selection (editing) or aggregated from selected elements' text (null with no document) */
  curFontFamily: string | null
  curFontSizePt: number | null
  /** Mixed selection font sizes (shown as "min+") */
  curFontSizeMixed?: boolean
  /** Current bullet char of the selection for the bullet gallery ('' = no bullet; null = mixed/unknown, nothing highlighted) */
  curBulletChar: string | null
  /** Current paragraph alignment of the selection ('left' when unset; null = mixed/no text, nothing highlighted) */
  curAlign: ParaAlign | null
  /** Fonts, paragraphs and text boxes: what the buttons show and the dialogs they open */
  text: TextRibbon
  /** Effective base direction of the selection's paragraphs (null = mixed/no text, nothing highlighted) */
  curRtl: boolean | null
  /** Editing: change the selection's font / set size (pt) */
  onFontFamily: (family: string) => void
  onFontSize: (pt: number) => void
  /** Paragraph alignment: execCommand while editing, element-level op when elements are selected */
  onAlign: (align: ParaAlign) => void
  /** Paragraph base direction toggle (selection while editing, element-level otherwise) */
  onDirection: (rtl: boolean) => void
  /** B/I/U/strikethrough of the whole text (when selected but not editing) */
  onTextToggle: (kind: 'bold' | 'italic' | 'underline' | 'strike') => void
  /** Element-level font color (selected but not editing; editing goes through onTextColor) */
  onElementTextColor: (hex: string, theme?: ThemeColorPick) => void
  /** Open the find/replace panel (⌘F) */
  onFindReplace: () => void
  /** Switch the current page's layout / reset layout (placeholders back in position) */
  onSetLayout: (layoutPath: string) => void
  onResetLayout: () => void
  /** Slide size (EMU); the menu reads the current size when it opens, to mark the preset and orientation */
  onSlideSize: (cx: number, cy: number) => void
  getSlideSize: () => Promise<{ cx: number; cy: number } | null>
  /** Slide Size › Custom Size… */
  onCustomSlideSize: () => void
  /** Element-level paragraph format (bullets/numbering/line spacing) */
  onParagraphFormat: (patch: ParagraphFormatPatch) => void
  onInsertTable: (rows: number, cols: number) => void
  /** The Transitions tab: the current page's transition and what can be done with it */
  transitions: TransitionsRibbon
  /** The Animations tab: the effects of what is picked and what can be done with them */
  animations: AnimationsRibbon
  /** The Slide Show tab */
  show: ShowTab
  /** Drawing tool (select = exit drawing) */
  inkTool: InkTool
  onInkTool: (tool: InkTool) => void
  /** How much of a stroke the eraser takes; picking one takes the eraser up */
  inkEraser: EraserKind
  onInkEraser: (kind: EraserKind) => void
  inkPen: InkPenSettings
  onInkPen: (settings: InkPenSettings) => void
  inkHighlighter: InkPenSettings
  onInkHighlighter: (settings: InkPenSettings) => void
  /** Current page's stroke count (clear button availability) */
  inkCount: number
  /** Clear all ink on the current page */
  onInkClearAll: () => void
  /** View mode (normal/outline/slide sorter/notes page/reading) */
  viewMode: SlidesViewMode
  onViewMode: (mode: SlidesViewMode) => void
  /** Open the slide, handout or notes master */
  onMaster: (kind: MasterViewKind) => void
  /** Zoom to fit the window */
  onZoomFit: () => void
  showRuler: boolean
  onToggleRuler: () => void
  /** Grid, guides and zoom of the View tab */
  view: ViewRibbon
  /** Notes pane (below the canvas, reads/writes pptx speaker notes) */
  showNotes: boolean
  onToggleNotes: () => void
  /** Comments pane (right side) */
  commentsOpen: boolean
  onToggleComments: () => void
  /** New comment: open the comments pane and focus the input */
  onNewComment: () => void
  /** Check Accessibility: its pane is open */
  accessibilityOpen: boolean
  onToggleAccessibility: () => void
  /** Another deck is beside this one */
  compareOpen: boolean
  onToggleCompare: () => void
  /** Current page's comment count (button badge) */
  commentCount: number
  // ── Insert tab extensions ────────────────────────────────────────────────
  /** Insert an icon (rasterized to a PNG image) */
  onInsertIcon: (def: IconDef, color: string) => void
  /** Insert a chart (sample data, writes a chart part) */
  onInsertChart: (kind: ChartPresetDef['kind']) => void
  /** Insert SmartArt */
  onInsertSmartArt: (def: SmartArtDef) => void
  /** The tools of a real diagram, and what makes one out of text */
  smartArt: SmartArtRibbon
  /** Insert WordArt (preset-styled text box) */
  onInsertWordArt: (preset: WordArtPreset) => void
  /** Insert date-time / slide number text boxes (dynamic fields) */
  onInsertField: (type: 'datetime' | 'slidenum') => void
  /** Open the hyperlink dialog (requires a selected element) */
  onOpenLink: () => void
  /** Action Settings of the selected object */
  onOpenAction: () => void
  /** Open the Summary / Section / Slide Zoom picker */
  onOpenZoom: (mode: ZoomMode) => void
  /** Section Zoom is only offered when the deck has sections */
  hasSections: boolean
  /** Document page count / current page */
  slideCount: number
  currentSlide: number
  /** Open the header & footer dialog */
  onOpenHeaderFooter: () => void
  /** Open a dialog to insert video/audio */
  onInsertMedia: (kind: 'video' | 'audio') => void
  /** Insert > Audio > Record Audio */
  onRecordAudio: () => void
  /** Open a dialog to insert a 3D model */
  onInsertModel3d: () => void
  /** Insert > Screenshot: a window, or a part of the screen */
  onScreenshot: () => void
  /** Screen recording state (true = recording, button shows stop) */
  recording: boolean
  onToggleScreenRecord: () => void
  // ── Contextual tabs: table design / chart design / picture format ────────────────
  /** Current selection category used to expose and activate contextual tabs */
  contextElementType?: 'table' | 'chart' | 'picture' | 'shape' | 'textShape' | 'mixed' | null
  /** Double-click on the canvas asks for the object's tools tab */
  tabRequest?: ContextTabRequest | null
  /** Told which tab is up */
  onTab?: (tab: string) => void
  /** Currently selected element sourceId (for contextual tab operation callbacks) */
  contextElementId?: string
  /** Current page index (for contextual tab operations) */
  contextSlideIndex?: number
  /** Chart created by this app (false = passthrough, chart design tab hidden) */
  /** Selected chart's current style (type highlight + chart element toggles display) */
  contextChartStyle?: ChartStyleInfo | null
  /** Theme-derived chart color schemes (falls back to the fixed palette when missing) */
  chartColorSchemes?: Array<{ key: string; label: string; colors: string[] }> | null
  /** Whether the selected picture supports background removal (audio/video poster frames etc. don't) */
  contextPictureCanCutout?: boolean
  /** Picture: enter cutout (background removal) mode */
  onPictureCutout?: () => void
  /** Picture: pick a file and swap the image in place */
  onPictureReplace?: () => void
  /** Picture: quarter turn (±90°) around its centre */
  onPictureRotate?: (deltaDeg: -90 | 90) => void
  /** Selected picture's current border (null = none) */
  contextPictureStroke?: { color: string; widthPt: number; dashPreset?: string } | null
  /** Outline of what is selected: what is picked of it (null clears it) */
  onPictureStroke?: (stroke: StrokeEdit | null) => void
  /** Arrowheads of the selected lines; null when something without loose ends is selected */
  contextLineEnds?: LineEnds | null
  /** Replace the selected shape's preset geometry while preserving its formatting and text */
  onChangeShape?: (prst: string) => void
  /** Shape style preset: fill + outline applied together (dash absent = solid) */
  onShapeStyle?: (style: ShapeStylePreset) => void
  /** Shape fill: color ('none' clears the fill) or gradient */
  onShapeFill?: (fill: FillSpec) => void
  /** Shape picture/texture fill: stretch or tile onto the selection; source = bundled
      texture preset bytes (base64), absent = system picker */
  onShapeFillImage?: (mode: 'stretch' | 'tile', source?: { base64: string; ext: string }) => void
  /** Selected shape's current fill (#RRGGBB, 'none' = no fill, null = non-solid): picker highlight + gradient preset base */
  contextShapeFill?: string | null
  /** The Table Design and Table Layout tabs: the table picked and what can be done with it */
  table: TableRibbon
  /** The Picture Format tab: the pictures picked and what can be done with them */
  pictures: PictureRibbon
  /** Shape Format tab: WordArt Styles */
  textEffects: TextEffectsRibbon
  /** The Playback tab, while videos or sounds alone are picked */
  media: MediaRibbon | null
  /** the 3D model picked, when it is one alone */
  model3d: Model3dRibbon | null
  /** Execute a chart edit operation */
  onEditChart?: (op: Omit<EditChartOp, 'slideIndex' | 'sourceId'>) => void
  /** Open the chart data edit dialog */
  onOpenChartDataDialog?: () => void
  /** Align/distribute selected elements (pure geometry, computed in the renderer then batchEditTransform) */
  onArrange?: (
    op:
      | 'left'
      | 'center-h'
      | 'right'
      | 'top'
      | 'center-v'
      | 'bottom'
      | 'distribute-h'
      | 'distribute-v'
      | 'same-w'
      | 'same-h'
      | 'same-size',
  ) => void
  /** Mirror the selection horizontally/vertically (a:xfrm flipH/flipV) */
  onFlip?: (axis: 'h' | 'v') => void
  /** Whether distribute operations are allowed (≥3 selected elements) */
  canDistribute?: boolean
  /** Whether same width/height operations are allowed (≥2 selected elements) */
  canMatchSize?: boolean
  /** Merge Shapes on the selected shapes (≥2 shapes) */
  onMergeShapes?: (mode: MergeMode) => void
  canMergeShapes?: boolean
}

/** Ribbon locals + props handed to the extracted tab components; rebuilt every render. */
export interface RibbonTabCtx extends Pick<
  Props,
  | 'aiOn'
  | 'aiOpen'
  | 'brushMode'
  | 'canDistribute'
  | 'canMatchSize'
  | 'onChangeCase'
  | 'onHighlight'
  | 'onLetterSpacing'
  | 'selectionPaneOpen'
  | 'onToggleSelectionPane'
  | 'canPaste'
  | 'curBulletChar'
  | 'curAlign'
  | 'curRtl'
  | 'curFontFamily'
  | 'curFontSizeMixed'
  | 'curFontSizePt'
  | 'currentSlide'
  | 'deckEmpty'
  | 'editing'
  | 'formatOpen'
  | 'hasBrushFormat'
  | 'hasDoc'
  | 'hasSelection'
  | 'hasTextSelection'
  | 'layouts'
  | 'layoutSize'
  | 'onAddSection'
  | 'onAddSlide'
  | 'onAddSlideWithLayout'
  | 'onAiPreset'
  | 'onAlign'
  | 'onDirection'
  | 'onArrange'
  | 'onFlip'
  | 'onCopy'
  | 'onCut'
  | 'onElementTextColor'
  | 'onFindReplace'
  | 'onFontFamily'
  | 'onFontSize'
  | 'onFormat'
  | 'onFormatBrushClick'
  | 'onFormatBrushDoubleClick'
  | 'onPickShape'
  | 'onInsertChart'
  | 'onInsertField'
  | 'onInsertIcon'
  | 'onInsertImage'
  | 'onInsertMedia'
  | 'onRecordAudio'
  | 'onInsertModel3d'
  | 'onScreenshot'
  | 'onInsertSmartArt'
  | 'onInsertTable'
  | 'onInsertWordArt'
  | 'onOpenZoom'
  | 'hasSections'
  | 'onNewComment'
  | 'onOpenHeaderFooter'
  | 'onOpenAction'
  | 'onOpenLink'
  | 'onParagraphFormat'
  | 'onPaste'
  | 'onResetLayout'
  | 'onSetLayout'
  | 'onTextColor'
  | 'onTextToggle'
  | 'onToggleAi'
  | 'onToggleFormat'
  | 'onToggleScreenRecord'
  | 'recording'
  | 'slideCount'
  | 'smartArt'
  | 'table'
  | 'text'
  | 'contextElementType'
  | 'zoom'
> {
  onSlideShow: ShowTab['onSlideShow']
  arrangeOpen: boolean
  caseOpen: boolean
  highlightOpen: boolean
  spacingOpen: boolean
  closePanels: (keep: RibbonPanelKey[]) => void
  collapseOpen: string | null
  collapsedGroups: string[]
  colorOpen: boolean
  commitFontDraft: (name?: string) => void
  commitSizeDraft: () => void
  fontDraft: string | null
  setFontDraft: Dispatch<SetStateAction<string | null>>
  dropBig: (
    key: InsertDropKey,
    icon: ReactNode,
    label: string,
    title: string,
    content: ReactNode,
    disabled?: boolean,
  ) => ReactNode
  fmtBtn: (cmd: FormatCmd, label: ReactNode, title: string, className?: string) => ReactNode
  fontOpen: boolean
  iconColor: string
  insertDrop: InsertDropKey | null
  lastBulletColor: string
  lastColor: string
  layoutOpen: boolean
  layoutPickOpen: boolean
  onCustomBulletColor: (value: string) => void
  onCustomTextColor: (value: string) => void
  setArrangeOpen: Dispatch<SetStateAction<boolean>>
  setCaseOpen: Dispatch<SetStateAction<boolean>>
  setHighlightOpen: Dispatch<SetStateAction<boolean>>
  setSpacingOpen: Dispatch<SetStateAction<boolean>>
  setCollapseOpen: Dispatch<SetStateAction<string | null>>
  setColorOpen: Dispatch<SetStateAction<boolean>>
  setFontOpen: Dispatch<SetStateAction<boolean>>
  setIconColor: Dispatch<SetStateAction<string>>
  setInsertDrop: Dispatch<SetStateAction<InsertDropKey | null>>
  setLastColor: Dispatch<SetStateAction<string>>
  setLayoutOpen: Dispatch<SetStateAction<boolean>>
  setLayoutPickOpen: Dispatch<SetStateAction<boolean>>
  setSizeDraft: Dispatch<SetStateAction<string | null>>
  setSizeOpen: Dispatch<SetStateAction<boolean>>
  setSlideShowFromStart: Dispatch<SetStateAction<boolean>>
  setSlideShowOpen: Dispatch<SetStateAction<boolean>>
  setTableDialogOpen: Dispatch<SetStateAction<boolean>>
  setTableHover: Dispatch<SetStateAction<{ r: number; c: number }>>
  setTableOpen: Dispatch<SetStateAction<boolean>>
  sizeDraft: string | null
  sizeOpen: boolean
  /** Home-tab split button memory: the last chosen start mode (true = from beginning) */
  slideShowFromStart: boolean
  slideShowOpen: boolean
  t: ReturnType<typeof useI18n>['t']
  tableDialogOpen: boolean
  tableHover: { r: number; c: number }
  tableOpen: boolean
}
