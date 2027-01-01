/**
 * Ribbon: tab bar + grouped buttons. Same mechanism as the apps/docs Ribbon
 * (local state switches tabs, .ribbon-body dispatches); content is trimmed to slide capabilities,
 * unimplemented items are grayed placeholders.
 */
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  useContext,
} from 'react'
import type { FillSpec, StrokeEdit } from '../../shared/ipc'
import type { ChartStyleInfo } from '@genoffice/pptx-render'
import { FONT_SIZE_PT_MAX, FONT_SIZE_PT_MIN } from '@genoffice/pptx-ops/font-size'
import {
  useDismissablePopover,
  useRibbonCollapse,
  QuickPrintButton,
  THEME_COLORS,
  THEME_COLOR_SHADES,
  STANDARD_COLORS,
  canPickScreenColor,
  pickScreenColor,
  documentPasswordText,
  ColorPicker,
  ColorPickerThemeContext,
  type ThemeColorPick,
  type ThemePaletteCell,
} from '@genoffice/ui'
import { getRecentColors, pushRecentColor } from '../recent-colors'
import { ICON_COLORS } from '../insert-presets'
import { THEME_PRESETS, type SlideThemePreset } from '../themes'
import { shapeStyles } from '../shape-styles'
import { RibbonThemeColors } from './RibbonThemeColors'
import { armColorInput, toPickerHex } from '../color-input'
import { useI18n, type StringKey } from '../i18n/locale'
import { useEscOverlay } from '../esc-overlay'
import {
  IconComment,
  IconCursor,
  IconEraser,
  IconNavPane,
  IconPageColor,
  IconPageSize,
  IconRedo,
  IconSave,
  IconAccessibility,
  IconCompare,
  IconAutoCorrect,
  IconLanguage,
  IconLasso,
  IconLock,
  IconMergeShapes,
  IconUndo,
  IconSwitchRowCol,
  IconAddChartElement,
  IconChartColors,
  IconEditChartData,
  IconQuickLayout,
  IconChangeChartType,
  IconPageBorders,
  IconShapes,
  IconShapeStyle,
  IconFillColor,
} from './icons'
// brand-supplied Review AI icon art (44px = 22px @2x), color baked in
import iconSpelling from '../assets/icon-spelling.png'
import iconTranslate from '../assets/icon-translate.png'
import texPaper from '../assets/textures/paper.png'
import texCanvas from '../assets/textures/canvas.png'
import texWood from '../assets/textures/wood.png'
import texMarble from '../assets/textures/marble.png'
import texGranite from '../assets/textures/granite.png'
import texDenim from '../assets/textures/denim.png'
import texCork from '../assets/textures/cork.png'
import texParchment from '../assets/textures/parchment.png'
import { ChartTypeDialog, isSurfaceKind, readsColumnsByPosition } from './ChartTypeDialog'
import { quickLayoutActive, quickLayoutOp, quickLayoutsFor } from '../chart-quick-layouts'
import { isChartexKind } from '../insert-presets'
import { ArrowStyles } from './LineEnds'
import {
  BIG,
  Group,
  RbCaret,
  closeSiblingPanels,
  type InsertDropKey,
  type Props,
  type RibbonPanelKey,
  type RibbonTabCtx,
} from './ribbon-shared'
export type { FormatCmd, SlidesViewMode } from './ribbon-shared'
import type { FormatCmd } from './ribbon-shared'
import { formatCmdLive } from './ribbon-shared'
import { RibbonHomeTab } from './RibbonHomeTab'
import { RibbonAnimationsTab } from './RibbonAnimationsTab'
import { RibbonInsertTab } from './RibbonInsertTab'
import { shapeEffectSections } from '../effect-presets'
import { PictureIcon } from './picture-icons'
import { EffectsMenu } from './RibbonPictureMenus'
import { DropButton, RibbonPictureTab } from './RibbonPictureTab'
import { RibbonWordArtGroup } from './RibbonWordArt'
import { RibbonModel3dTab } from './RibbonModel3dTab'
import { RibbonPlaybackTab } from './RibbonPlaybackTab'
import { RibbonTableDesignTab, RibbonTableLayoutTab } from './RibbonTableTabs'
import { RibbonTransitionsTab } from './RibbonTransitionsTab'
import { EraserButton } from './EraserButton'
import { RibbonShowTab } from './RibbonShowTab'
import { RibbonViewTab } from './RibbonViewTab'
import { ShapeGalleryContent } from './ShapeGalleryPopover'
import { fitGallery } from './gallery-fit'
import { contextTabsFor, type ContextTab } from './context-tabs'
import { CommandSearch } from './CommandSearch'
import { TAB_LABEL, type Command, type MainTab } from '../command-catalog'
import { pressCommand, shortName } from '../command-search'
import { RibbonSmartArtTab } from './RibbonSmartArtTab'
import {
  defaultNewSlideSize,
  isPortrait,
  matchSlideSizePreset,
  presetSize,
  saveDefaultNewSlideSize,
} from '../slide-size'

const IS_MAC = navigator.platform.toLowerCase().includes('mac')
/** shell tab mode: the tab strip above owns traffic lights / caption buttons */
const IN_TAB = new URLSearchParams(window.location.search).get('mode') === 'tab'

// Mac has no "File" tab (file operations go through the native menu), Windows does
const TABS: readonly MainTab[] = IS_MAC
  ? ['home', 'insert', 'draw', 'design', 'transitions', 'animations', 'slideShow', 'review', 'view']
  : [
      'file',
      'home',
      'insert',
      'draw',
      'design',
      'transitions',
      'animations',
      'slideShow',
      'review',
      'view',
    ]

// display names only — tp.name stays as written into theme*.xml
const THEME_NAME: Record<string, StringKey> = {
  office: 'ribbonThemeOffice',
  ember: 'ribbonThemeEmber',
  indigo: 'ribbonThemeIndigo',
  forest: 'ribbonThemeForest',
  cream: 'ribbonThemeCream',
  rose: 'ribbonThemeRose',
  graphite: 'ribbonThemeGraphite',
  midnight: 'ribbonThemeMidnight',
}
const themeDisplayName = (tp: SlideThemePreset, t: (key: StringKey) => string): string =>
  THEME_NAME[tp.id] ? t(THEME_NAME[tp.id]) : tp.name

/** Translation target languages (for AI proofread/translate presets) */
const TRANSLATE_TARGETS: StringKey[] = [
  'ribbonLangEnglish',
  'ribbonLangSimplifiedChinese',
  'ribbonLangJapanese',
  'ribbonLangKorean',
  'ribbonLangFrench',
  'ribbonLangGerman',
  'ribbonLangSpanish',
  'ribbonLangThai',
  'ribbonLangIndonesian',
  'ribbonLangRussian',
  'ribbonLangArabic',
  'ribbonLangPortuguese',
  'ribbonLangItalian',
  'ribbonLangPolish',
  'ribbonLangCzech',
  'ribbonLangDutch',
  'ribbonLangMalay',
  'ribbonLangHebrew',
  'ribbonLangHindi',
  'ribbonLangTraditionalChinese',
  'ribbonLangVietnamese',
]

/** One-time "AI rewrites the whole document" acknowledgement */
const AI_REWRITE_ACK_KEY = 'slides-ai-rewrite-ack'

// Draw tab palettes/pen widths (same as apps/docs DrawTab)
const INK_COLORS = [
  '000000',
  'C00000',
  'FF0000',
  'FFC000',
  'FFFF00',
  '92D050',
  '00B050',
  '00B0F0',
  '0070C0',
  '7030A0',
]
const PEN_WIDTHS = [1, 2, 3.5, 5]
const HIGHLIGHTER_WIDTHS = [6, 10, 16]

/** Draw-tab pen gallery presets (tray of ready pens) */
interface PenPreset {
  kind: 'pen' | 'highlighter'
  color: string
  width: number
}

const DEFAULT_PEN_PRESETS: PenPreset[] = [
  { kind: 'pen', color: '000000', width: 2 },
  { kind: 'pen', color: 'FF0000', width: 2 },
  { kind: 'pen', color: '0070C0', width: 2 },
  { kind: 'highlighter', color: 'FFFF00', width: 10 },
  { kind: 'highlighter', color: '00B050', width: 10 },
]

/** Pen thumbnail hanging tip-down in the tray */
function PenThumb({ kind, color }: { kind: PenPreset['kind']; color: string }) {
  const c = `#${color}`
  return kind === 'pen' ? (
    <svg width="24" height="56" viewBox="0 0 24 56" aria-hidden="true">
      <rect x="5" y="0" width="14" height="34" rx="2.5" fill={c} />
      <path d="M5 34h14l-3.5 8h-7Z" fill={c} opacity="0.85" />
      <rect x="8.6" y="41" width="6.8" height="3.4" rx="1.2" fill="#fff" opacity="0.9" />
      <path d="M8.5 44.5h7L12 55Z" fill={c} />
    </svg>
  ) : (
    <svg width="26" height="56" viewBox="0 0 26 56" aria-hidden="true">
      <rect x="3" y="0" width="20" height="36" rx="2.5" fill={c} />
      <path d="M6 36h14l-2.5 9h-8Z" fill={c} opacity="0.8" />
      <path d="M9 45h8l-1.5 8h-5Z" fill={c} />
    </svg>
  )
}

// ── Constants + helper components used by contextual tabs ─────────────────────

/** Chart style presets (legend/gridlines/data labels/bar width combinations, applied to the same-named EditChartOp fields) */
interface ChartStylePreset {
  key: string
  label: StringKey
  style: {
    legendPos: 'b' | 't' | 'r' | 'l' | 'none'
    dataLabels: boolean
    gridlines: boolean
    gapWidthPct: number
  }
}
const CHART_STYLE_PRESETS: ChartStylePreset[] = [
  {
    key: 'classic',
    label: 'ribbonChartStyleClassic',
    style: { legendPos: 'b', dataLabels: false, gridlines: false, gapWidthPct: 150 },
  },
  {
    key: 'grid',
    label: 'ribbonChartStyleGrid',
    style: { legendPos: 'b', dataLabels: false, gridlines: true, gapWidthPct: 150 },
  },
  {
    key: 'labeled',
    label: 'ribbonDataLabels',
    style: { legendPos: 'b', dataLabels: true, gridlines: false, gapWidthPct: 150 },
  },
  {
    key: 'detail',
    label: 'ribbonChartStyleDetail',
    style: { legendPos: 'b', dataLabels: true, gridlines: true, gapWidthPct: 150 },
  },
  {
    key: 'minimal',
    label: 'ribbonChartStyleMinimal',
    style: { legendPos: 'none', dataLabels: false, gridlines: false, gapWidthPct: 150 },
  },
  {
    key: 'minimal-labeled',
    label: 'ribbonChartStyleMinimalLabeled',
    style: { legendPos: 'none', dataLabels: true, gridlines: false, gapWidthPct: 150 },
  },
  {
    key: 'bold',
    label: 'ribbonChartStyleBold',
    style: { legendPos: 'b', dataLabels: false, gridlines: true, gapWidthPct: 50 },
  },
  {
    key: 'slim',
    label: 'ribbonChartStyleSlim',
    style: { legendPos: 'b', dataLabels: false, gridlines: true, gapWidthPct: 300 },
  },
  {
    key: 'legend-top',
    label: 'ribbonChartStyleLegendTop',
    style: { legendPos: 't', dataLabels: false, gridlines: true, gapWidthPct: 150 },
  },
  {
    key: 'legend-right',
    label: 'ribbonChartStyleLegendRight',
    style: { legendPos: 'r', dataLabels: false, gridlines: true, gapWidthPct: 150 },
  },
]

/** Whether the current chart style matches a preset (bar width compared only for bar-family charts). */
function chartPresetActive(info: ChartStyleInfo | null | undefined, p: ChartStylePreset): boolean {
  if (!info) return false
  const s = p.style
  const barKind =
    info.kind === 'bar' ||
    info.kind === 'bar3D' ||
    info.kind === 'barStacked' ||
    info.kind === 'comboBarLine'
  return (
    info.legendPos === s.legendPos &&
    info.dataLabels === s.dataLabels &&
    info.gridlines === s.gridlines &&
    (!barKind || (info.gapWidthPct ?? 150) === s.gapWidthPct)
  )
}

/** Style preset thumbnail (draws a bar/line/pie sample per the current chart type). */
function ChartStyleThumb({
  kind,
  style,
}: {
  kind?: ChartStyleInfo['kind']
  style: ChartStylePreset['style']
}) {
  const W = 64
  const H = 40
  const C1 = '#4472C4'
  const C2 = '#ED7D31'
  const plot = { x: 5, y: 4, w: W - 10, h: H - 9 }
  if (style.legendPos === 'b') plot.h -= 6
  else if (style.legendPos === 't') {
    plot.y += 7
    plot.h -= 7
  } else if (style.legendPos === 'r') plot.w -= 13
  else if (style.legendPos === 'l') {
    plot.x += 13
    plot.w -= 13
  }
  const els: ReactNode[] = []
  const family =
    kind === 'line' || kind === 'area' || kind === 'scatter' || kind === 'radar'
      ? 'line'
      : kind === 'pie' || kind === 'pie3D' || kind === 'doughnut'
        ? 'pie'
        : 'bar'
  if (style.gridlines && family !== 'pie') {
    for (let i = 1; i <= 3; i++) {
      const y = plot.y + (plot.h * i) / 4
      els.push(
        <line
          key={`g${i}`}
          x1={plot.x}
          y1={y}
          x2={plot.x + plot.w}
          y2={y}
          stroke="#DADADA"
          strokeWidth={0.8}
        />,
      )
    }
  }
  if (family === 'bar') {
    const vals: Array<[number, number]> = [
      [0.55, 0.35],
      [0.8, 0.5],
      [0.65, 0.9],
    ]
    const slot = plot.w / 3
    const barW = Math.min(slot / (2 + style.gapWidthPct / 100), slot * 0.45)
    vals.forEach(([a, b], i) => {
      const gx = plot.x + i * slot + (slot - barW * 2) / 2
      const draw = (v: number, off: number, color: string, key: string) => {
        const h = plot.h * v
        els.push(
          <rect
            key={key}
            x={gx + off}
            y={plot.y + plot.h - h}
            width={barW}
            height={h}
            fill={color}
          />,
        )
        if (style.dataLabels)
          els.push(
            <circle
              key={`${key}d`}
              cx={gx + off + barW / 2}
              cy={plot.y + plot.h - h - 2.5}
              r={1.1}
              fill="#777"
            />,
          )
      }
      draw(a, 0, C1, `b${i}a`)
      draw(b, barW, C2, `b${i}b`)
    })
  } else if (family === 'line') {
    const mk = (vals: number[], color: string, key: string) => {
      const pts = vals.map(
        (v, i) => [plot.x + (plot.w * (i + 0.5)) / vals.length, plot.y + plot.h * (1 - v)] as const,
      )
      els.push(
        <polyline
          key={key}
          points={pts.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
        />,
      )
      if (style.dataLabels)
        pts.forEach((p, i) =>
          els.push(<circle key={`${key}d${i}`} cx={p[0]} cy={p[1] - 2.5} r={1.1} fill="#777" />),
        )
    }
    mk([0.3, 0.55, 0.45, 0.8], C1, 'l1')
    mk([0.15, 0.35, 0.6, 0.5], C2, 'l2')
  } else {
    const cx = plot.x + plot.w / 2
    const cy = plot.y + plot.h / 2
    const r = Math.min(plot.w, plot.h) / 2 - 1
    // Main circle + 120° sector (clockwise from 12 o'clock)
    els.push(<circle key="p1" cx={cx} cy={cy} r={r} fill={C1} />)
    const a = ((-90 + 120) * Math.PI) / 180
    els.push(
      <path
        key="p2"
        d={`M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r} Z`}
        fill={C2}
      />,
    )
    if (kind === 'doughnut')
      els.push(<circle key="ph" cx={cx} cy={cy} r={r * 0.45} fill="var(--surface, #fff)" />)
    if (style.dataLabels) {
      els.push(<circle key="pd1" cx={cx - r * 0.45} cy={cy + r * 0.2} r={1.1} fill="#fff" />)
      els.push(<circle key="pd2" cx={cx + r * 0.5} cy={cy - r * 0.3} r={1.1} fill="#fff" />)
    }
  }
  // Legend dots
  if (style.legendPos !== 'none') {
    const horiz = style.legendPos === 'b' || style.legendPos === 't'
    const ly = style.legendPos === 'b' ? H - 4 : style.legendPos === 't' ? 4 : H / 2 - 3
    const lx = style.legendPos === 'r' ? W - 9 : style.legendPos === 'l' ? 4 : W / 2 - 7
    els.push(<rect key="lg1" x={lx} y={ly - 1.5} width={5} height={3} fill={C1} />)
    els.push(
      <rect
        key="lg2"
        x={horiz ? lx + 9 : lx}
        y={horiz ? ly - 1.5 : ly + 4.5}
        width={5}
        height={3}
        fill={C2}
      />,
    )
  }
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {els}
    </svg>
  )
}

/** Chart color schemes */
const CHART_COLOR_SCHEME_UI: Array<{ key: string; label: StringKey; colors: string[] }> = [
  { key: 'default', label: 'ribbonSchemeDefault', colors: [] },
  { key: 'blue', label: 'ribbonSchemeBlue', colors: ['#2E75B6', '#4472C4', '#5B9BD5', '#70AD47'] },
  { key: 'warm', label: 'ribbonSchemeWarm', colors: ['#ED7D31', '#FFC000', '#FF0000', '#C55A11'] },
  { key: 'cool', label: 'ribbonSchemeCool', colors: ['#0070C0', '#00B0F0', '#00B0A0', '#7030A0'] },
  { key: 'mono', label: 'ribbonSchemeMono', colors: ['#404040', '#666666', '#888888', '#AAAAAA'] },
]

/** per-tab priority for responsive collapse: when the ribbon
 * body overflows, these groups (in order) fold into a single dropdown button */
const COLLAPSE_ORDER: Record<string, string[]> = {
  home: ['slides', 'panes', 'aiTools', 'slideShow', 'paragraph', 'clipboard', 'font'],
  insert: ['media', 'links', 'symbols', 'images', 'illustrations', 'text'],
  transitions: ['transitions'],
  animations: ['animation'],
  tableDesign: ['tblStyles', 'tblOptions'],
  tableLayout: ['tblSelect', 'tblSize', 'tblMerge', 'tblCellSize', 'tblAlign', 'tblRows'],
  view: ['viewMaster', 'viewZoom', 'viewShow'],
  pictureFormat: ['picArrange', 'picStyles', 'picAdjust'],
  playback: ['pbStyles', 'pbEditing', 'pbOptions'],
  smartArtDesign: ['saLayouts', 'saStyles', 'saCreate'],
  model3dFormat: ['m3dRotation', 'm3dViews'],
}

/** Bundled seamless texture-fill presets (tiled at natural size when applied). */
const FILL_TEXTURES: Array<{ url: string; tipKey: StringKey }> = [
  { url: texPaper, tipKey: 'ribbonTexturePaper' },
  { url: texCanvas, tipKey: 'ribbonTextureCanvas' },
  { url: texWood, tipKey: 'ribbonTextureWood' },
  { url: texMarble, tipKey: 'ribbonTextureMarble' },
  { url: texGranite, tipKey: 'ribbonTextureGranite' },
  { url: texDenim, tipKey: 'ribbonTextureDenim' },
  { url: texCork, tipKey: 'ribbonTextureCork' },
  { url: texParchment, tipKey: 'ribbonTextureParchment' },
]

/** Bundled asset → raw base64 (for shipping texture bytes over IPC). */
async function urlToBase64(url: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Right-pointing chevron on the gradient/texture submenu rows. */
function RbSubCaret() {
  return (
    <svg
      className="rbf-sub-caret"
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M9.25 5.5 15.75 12l-6.5 6.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** #RRGGBB blended toward `to` by t (0..1); gradient preset variants. */
function mixHex(from: string, to: string, t: number): string {
  const pf = parseInt(from.slice(1), 16)
  const pt = parseInt(to.slice(1), 16)
  const ch = (shift: number) => {
    const a = (pf >> shift) & 255
    const b = (pt >> shift) & 255
    return Math.round(a + (b - a) * t)
  }
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0').toUpperCase()}`
}

/**
 * PowerPoint-style shape fill popup: no-fill, theme colors + shades, standard
 * colors, recent colors, more-colors native picker, then picture / gradient
 * variants / texture. Color sections reuse the shared picker's gcp-* styling
 * (the popup root carries .gcp-palette); previews/values are document colors,
 * set inline.
 */
function ShapeFillMenu({
  currentFill,
  onPickFill,
  onPickImage,
  onMoreGradient,
  onClose,
}: {
  /** Selected shape's solid fill #RRGGBB, 'none' when the shape has no fill (null = non-solid) */
  currentFill: string | null | undefined
  onPickFill: (fill: FillSpec) => void
  onPickImage:
    ((mode: 'stretch' | 'tile', source?: { base64: string; ext: string }) => void) | undefined
  /** "More Gradients…": opens the format pane's gradient editor */
  onMoreGradient: (() => void) | undefined
  onClose: () => void
}) {
  const { t } = useI18n()
  const recent = getRecentColors()
  const isNoFill = currentFill === 'none'
  const current = !currentFill || isNoFill ? null : currentFill.toUpperCase()
  // Gradient/texture preset flyout: opens beside its row on hover, survives the
  // pointer crossing the gap via a short close delay
  const [flyout, setFlyout] = useState<{
    kind: 'gradient' | 'texture'
    x: number
    y: number
  } | null>(null)
  const flyoutTimer = useRef<number | null>(null)
  const cancelFlyoutClose = () => {
    if (flyoutTimer.current) window.clearTimeout(flyoutTimer.current)
    flyoutTimer.current = null
  }
  const scheduleFlyoutClose = () => {
    cancelFlyoutClose()
    flyoutTimer.current = window.setTimeout(() => setFlyout(null), 150)
  }
  const openFlyout = (kind: 'gradient' | 'texture', e: React.MouseEvent<HTMLElement>) => {
    cancelFlyoutClose()
    const r = e.currentTarget.getBoundingClientRect()
    setFlyout({
      kind,
      x: Math.min(r.right + 4, window.innerWidth - 270),
      y: Math.min(r.top - 8, window.innerHeight - (kind === 'texture' ? 160 : 190)),
    })
  }
  useEffect(() => cancelFlyoutClose, [])
  const palette = useContext(ColorPickerThemeContext)
  const pickHex = (hex: string, theme?: ThemeColorPick) => {
    onClose()
    if (!theme) pushRecentColor(hex)
    onPickFill(theme ? { ...theme, hex } : hex)
  }
  const themeSwatch = ({ hex, ...theme }: ThemePaletteCell, key: string) => {
    const bare = hex.slice(1).toUpperCase()
    return swatch(bare, hex.toUpperCase(), `${key}-${bare}`, theme)
  }
  const swatch = (bare: string, title: string, key?: string, theme?: ThemeColorPick) => (
    <button
      key={key ?? bare}
      type="button"
      className={`gcp-swatch ${current === `#${bare.toUpperCase()}` ? 'selected' : ''}`}
      title={title}
      style={{ background: `#${bare}` }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => pickHex(`#${bare}`, theme)}
    />
  )
  // Gradient variants: light/dark rows built from the shape's color (fallback: last used, then Office blue)
  const base = current ?? recent[0] ?? '#4472C4'
  const variants = [
    { from: mixHex(base, '#FFFFFF', 0.7), to: base, tip: t('ribbonGradientLight') },
    { from: base, to: mixHex(base, '#000000', 0.5), tip: t('ribbonGradientDark') },
  ]
  // OOXML angle (0°=left→right, 90°=top→bottom) with its CSS preview equivalent
  const dirs: Array<{ angleDeg?: number; radial?: boolean; css: string; tip: string }> = [
    { angleDeg: 90, css: 'linear-gradient(180deg', tip: t('ribbonGradientDirDown') },
    { angleDeg: 0, css: 'linear-gradient(90deg', tip: t('ribbonGradientDirRight') },
    { angleDeg: 45, css: 'linear-gradient(135deg', tip: t('ribbonGradientDirDiag') },
    { radial: true, css: 'radial-gradient(circle', tip: t('ribbonGradientDirRadial') },
  ]
  return (
    <div className="rb-drop gcp-palette rb-fill-menu" onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`gcp-auto ${isNoFill ? 'selected' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onClose()
          onPickFill('none')
        }}
      >
        {t('paneFormatNoFill')}
      </button>
      <div className="gcp-section-title">{t('ribbonThemeColorsSection')}</div>
      <div className="gcp-theme-base">
        {palette
          ? palette[0]?.map((cell, c) => themeSwatch(cell, `0-${c}`))
          : THEME_COLORS.map((c) => swatch(c.hex, c.name))}
      </div>
      <div className="gcp-theme-shades">
        {palette
          ? palette
              .slice(1)
              .flatMap((row, r) => row.map((cell, c) => themeSwatch(cell, `${r + 1}-${c}`)))
          : THEME_COLOR_SHADES.flatMap((row, r) =>
              row.map((hex, c) => swatch(hex, `#${hex}`, `${r}-${c}-${hex}`)),
            )}
      </div>
      <div className="gcp-section-title">{t('ribbonStandardColors')}</div>
      <div className="gcp-standard-row">{STANDARD_COLORS.map((c) => swatch(c.hex, c.name))}</div>
      {recent.length > 0 && (
        <>
          <div className="gcp-section-title">{t('ribbonRecentColors')}</div>
          <div className="gcp-standard-row">
            {recent.map((hex, i) => swatch(hex.slice(1), hex, `recent-${i}-${hex}`))}
          </div>
        </>
      )}
      <div className="rbf-actions">
        <label className="rbf-row">
          {t('ribbonMoreFillColors')}
          <input
            type="color"
            defaultValue={(current ?? '#ffffff').toLowerCase()}
            onPointerDown={(e) => armColorInput(e.currentTarget)}
            onChange={(e) => {
              pushRecentColor(e.target.value)
              onPickFill(e.target.value)
            }}
          />
        </label>
        {canPickScreenColor() && (
          <button
            type="button"
            className="rbf-row"
            onClick={() => {
              void pickScreenColor().then((hex) => {
                if (hex) pickHex(hex)
              })
            }}
          >
            {t('ribbonEyedropper')}
          </button>
        )}
        {onPickImage && (
          <button
            type="button"
            className="rbf-row"
            onClick={() => {
              onClose()
              onPickImage('stretch')
            }}
          >
            {t('ribbonFillPicture')}
          </button>
        )}
        <button
          type="button"
          className="rbf-row rbf-row-sub"
          onMouseEnter={(e) => openFlyout('gradient', e)}
          onMouseLeave={scheduleFlyoutClose}
          onClick={(e) => openFlyout('gradient', e)}
        >
          {t('paneFormatGradient')}
          <RbSubCaret />
        </button>
        {onPickImage && (
          <button
            type="button"
            className="rbf-row rbf-row-sub"
            onMouseEnter={(e) => openFlyout('texture', e)}
            onMouseLeave={scheduleFlyoutClose}
            onClick={(e) => openFlyout('texture', e)}
          >
            {t('ribbonFillTexture')}
            <RbSubCaret />
          </button>
        )}
      </div>
      {flyout && (
        <div
          className="rbf-flyout"
          style={{ left: flyout.x, top: flyout.y }}
          onMouseEnter={cancelFlyoutClose}
          onMouseLeave={scheduleFlyoutClose}
        >
          {flyout.kind === 'gradient' ? (
            <>
              <div className="rbf-actions rbf-actions-top">
                <button
                  type="button"
                  className="rbf-row"
                  onClick={() => {
                    onClose()
                    onPickFill(base)
                  }}
                >
                  {t('ribbonNoGradient')}
                </button>
              </div>
              {variants.map((v, vi) => (
                <React.Fragment key={vi}>
                  <div className="gcp-section-title">{v.tip}</div>
                  <div className="rbf-gradients">
                    {dirs.map((d, di) => (
                      <button
                        key={`${vi}-${di}`}
                        type="button"
                        className="rbf-gradient-tile"
                        title={d.tip}
                        style={{ background: `${d.css}, ${v.from}, ${v.to})` }}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onClose()
                          onPickFill({
                            gradient: {
                              from: v.from,
                              to: v.to,
                              ...(d.radial ? { radial: true } : { angleDeg: d.angleDeg! }),
                            },
                          })
                        }}
                      />
                    ))}
                  </div>
                </React.Fragment>
              ))}
              {onMoreGradient && (
                <div className="rbf-actions">
                  <button
                    type="button"
                    className="rbf-row"
                    onClick={() => {
                      onClose()
                      onMoreGradient()
                    }}
                  >
                    {t('ribbonGradientMore')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="rbf-textures">
                {FILL_TEXTURES.map((tex) => (
                  <button
                    key={tex.tipKey}
                    type="button"
                    className="rbf-texture-tile"
                    title={t(tex.tipKey)}
                    style={{ backgroundImage: `url(${tex.url})`, backgroundSize: '64px 64px' }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onClose()
                      void urlToBase64(tex.url).then((base64) =>
                        onPickImage?.('tile', { base64, ext: 'png' }),
                      )
                    }}
                  />
                ))}
              </div>
              <div className="rbf-actions">
                <button
                  type="button"
                  className="rbf-row"
                  onClick={() => {
                    onClose()
                    onPickImage?.('tile')
                  }}
                >
                  {t('ribbonTextureMore')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function Ribbon({
  hasDoc,
  deckEmpty,
  canUndo,
  canRedo,
  dirty,
  editing,
  autoSave,
  onAutoSaveChange,
  onOpen,
  onSave,
  onUndo,
  onRedo,
  onSaveAs,
  onOpenPassword,
  onOpenLanguage,
  onExportPdf,
  onExportVideo,
  onPrint,
  onQuickPrint,
  listPrinters,
  quickPrintPrefStore,
  getPrintPageCount,
  onQuickPrintNotice,
  onExportImages,
  onExportImagesJpg,
  onFormat,
  zoom,
  onZoom,
  showThumbs,
  onToggleThumbs,
  aiOn,
  aiOpen,
  onToggleAi,
  onAiPreset,
  onPickShape,
  onInsertImage,
  onFormatBackground,
  onApplyTheme,
  themeColors,
  onAddSlide,
  onAddSlideWithLayout,
  onAddSection,
  layouts,
  layoutSize,
  formatOpen,
  onToggleFormat,
  hasSelection,
  hasTextSelection,
  canPaste,
  onCopy,
  onCut,
  onPaste,
  hasBrushFormat,
  brushMode,
  onFormatBrushClick,
  onFormatBrushDoubleClick,
  onTextColor,
  curBulletChar,
  curAlign,
  table,
  pictures,
  textEffects,
  media,
  model3d,
  text,
  curRtl,
  curFontFamily,
  curFontSizePt,
  curFontSizeMixed,
  onFontFamily,
  onFontSize,
  onAlign,
  onDirection,
  onTextToggle,
  onElementTextColor,
  onFindReplace,
  onSetLayout,
  onResetLayout,
  onSlideSize,
  getSlideSize,
  onCustomSlideSize,
  onParagraphFormat,
  onInsertTable,
  transitions,
  animations,
  show,
  inkTool,
  onInkTool,
  inkEraser,
  onInkEraser,
  inkPen,
  onInkPen,
  inkHighlighter,
  onInkHighlighter,
  inkCount,
  onInkClearAll,
  viewMode,
  onViewMode,
  onMaster,
  onZoomFit,
  showRuler,
  onToggleRuler,
  view,
  showNotes,
  onToggleNotes,
  commentsOpen,
  onToggleComments,
  onNewComment,
  accessibilityOpen,
  onToggleAccessibility,
  compareOpen,
  onToggleCompare,
  commentCount,
  onInsertIcon,
  onInsertChart,
  onInsertSmartArt,
  smartArt,
  onInsertWordArt,
  onInsertField,
  onOpenLink,
  onOpenAction,
  onOpenZoom,
  hasSections,
  slideCount,
  currentSlide,
  onOpenHeaderFooter,
  onInsertMedia,
  onRecordAudio,
  onInsertModel3d,
  onScreenshot,
  recording,
  onToggleScreenRecord,
  contextElementType,
  tabRequest,
  onTab,
  contextElementId: _contextElementId,
  contextSlideIndex: _contextSlideIndex,
  contextChartStyle,
  chartColorSchemes,
  contextPictureCanCutout,
  contextPictureStroke,
  contextLineEnds,
  onPictureStroke,
  onChangeShape,
  onShapeStyle,
  onShapeFill,
  onShapeFillImage,
  contextShapeFill,
  onPictureCutout,
  onPictureReplace,
  onPictureRotate,
  onEditChart,
  onOpenChartDataDialog,
  onArrange,
  onFlip,
  canDistribute,
  canMatchSize,
  onMergeShapes,
  canMergeShapes,
  onChangeCase,
  onHighlight,
  onLetterSpacing,
  selectionPaneOpen,
  onToggleSelectionPane,
  onAskAi,
  onStatus,
}: Props) {
  const { t, lang } = useI18n()
  const themeGrid = useContext(ColorPickerThemeContext)
  const contextTabs = contextTabsFor(
    contextElementType,
    media ? 'media' : smartArt.node ? 'diagram' : model3d ? 'model3d' : null,
  )

  const [tab, setTab] = useState<MainTab | ContextTab>('home')
  useEffect(() => onTab?.(tab), [tab, onTab])
  const [fileOpen, setFileOpen] = useState(false)
  const [colorOpen, setColorOpen] = useState(false)
  const [fontOpen, setFontOpen] = useState(false)
  const [sizeOpen, setSizeOpen] = useState(false)
  const [layoutPickOpen, setLayoutPickOpen] = useState(false)
  const [slideSizeOpen, setSlideSizeOpen] = useState(false)
  const [deckSize, setDeckSize] = useState<{ cx: number; cy: number } | null>(null)
  const [pictureBorderOpen, setPictureBorderOpen] = useState(false)
  const [changeShapeOpen, setChangeShapeOpen] = useState(false)
  const [shapeStyleOpen, setShapeStyleOpen] = useState(false)
  const [shapeFillOpen, setShapeFillOpen] = useState(false)
  // Debounced picture-border commit: color drags fire repeatedly, and a pending
  // color commit must not clobber a width click landing meanwhile
  const pictureBorderTimer = useRef<number | null>(null)
  const pictureBorderDraft = useRef<StrokeEdit | null>(null)
  const commitPictureBorder = (patch: StrokeEdit, immediate = false) => {
    if (pictureBorderTimer.current) window.clearTimeout(pictureBorderTimer.current)
    // only what was picked: each of several shapes keeps the rest of its own line
    const draft = { ...pictureBorderDraft.current, ...patch }
    if (patch.color) delete draft.colorScheme
    pictureBorderDraft.current = draft
    const fire = () => {
      pictureBorderTimer.current = null
      pictureBorderDraft.current = null
      onPictureStroke?.(draft)
    }
    if (immediate) fire()
    else pictureBorderTimer.current = window.setTimeout(fire, 200)
  }
  /** A border change that still waits holds the draft before it and would undo what is sent now */
  const dropPictureBorder = () => {
    if (pictureBorderTimer.current) window.clearTimeout(pictureBorderTimer.current)
    pictureBorderTimer.current = null
    pictureBorderDraft.current = null
  }
  const [lastColor, setLastColor] = useState('#C43E1C')
  // Bullet color "more colors" native picker echo
  const [lastBulletColor, setLastBulletColor] = useState('#C43E1C')
  // Font-size combobox draft: non-null while the input is focused (typed but not yet applied)
  const [sizeDraft, setSizeDraft] = useState<string | null>(null)
  // Font-family combobox draft: free-typed names cover weight variants absent from the list
  const [fontDraft, setFontDraft] = useState<string | null>(null)
  const [tableOpen, setTableOpen] = useState(false)
  const [tableHover, setTableHover] = useState({ r: 0, c: 0 })
  const [tableDialogOpen, setTableDialogOpen] = useState(false)
  const [layoutOpen, setLayoutOpen] = useState(false)
  // responsive-collapse state (see the collapse effect below)
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([])
  const [collapseOpen, setCollapseOpen] = useState<string | null>(null)
  const [translateOpen, setTranslateOpen] = useState(false)
  const [arrangeOpen, setArrangeOpen] = useState(false)
  const [caseOpen, setCaseOpen] = useState(false)
  const [highlightOpen, setHighlightOpen] = useState(false)
  const [spacingOpen, setSpacingOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [slideShowOpen, setSlideShowOpen] = useState(false)
  const [slideShowFromStart, setSlideShowFromStart] = useState(false)
  // Insert tab dropdown galleries (at most one open at a time)
  const [insertDrop, setInsertDrop] = useState<InsertDropKey | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  // Chart design: dropdown panels (add chart element / change colors, at most one open at a time)
  const [chartDrop, setChartDrop] = useState<'elements' | 'layouts' | 'colors' | null>(null)
  const chartEx = isChartexKind(contextChartStyle?.kind)
  const surfaceChart = isSurfaceKind(contextChartStyle?.presetKind)
  // a stock chart's marks and a surface's bands are not coloured series by series
  const noSeriesColors =
    chartEx ||
    surfaceChart ||
    contextChartStyle?.presetKind === 'stockHLC' ||
    contextChartStyle?.presetKind === 'stockOHLC'
  // Draw tab pen gallery: per-preset customisations live for the session;
  // clicking the already-selected pen opens its color/width flyout
  const [penPresets, setPenPresets] = useState<PenPreset[]>(DEFAULT_PEN_PRESETS)
  const [selectedPen, setSelectedPen] = useState(0)
  const [penFlyout, setPenFlyout] = useState<{ index: number; x: number; y: number } | null>(null)
  const [chartTypeDlgOpen, setChartTypeDlgOpen] = useState(false)
  const chartTitleRef = useRef<HTMLInputElement>(null)
  const catAxisRef = useRef<HTMLInputElement>(null)
  const valAxisRef = useRef<HTMLInputElement>(null)
  const [iconColor, setIconColor] = useState(ICON_COLORS[0]!)

  // One ribbon popup at a time: every dropdown trigger closes its siblings on
  // mousedown (via closeSiblingPanels) before its own click-toggle runs, so
  // popups never stack. `keep` names the popups that must survive the sweep —
  // the trigger's own (its toggle decides) and, for nested triggers, the panel
  // anchoring them.
  const closePanels = useCallback((keep: RibbonPanelKey[] = []) => {
    if (!keep.includes('file')) setFileOpen(false)
    if (!keep.includes('color')) setColorOpen(false)
    if (!keep.includes('font')) setFontOpen(false)
    if (!keep.includes('size')) setSizeOpen(false)
    if (!keep.includes('layoutPick')) setLayoutPickOpen(false)
    if (!keep.includes('slideSize')) setSlideSizeOpen(false)
    if (!keep.includes('pictureBorder')) setPictureBorderOpen(false)
    if (!keep.includes('changeShape')) setChangeShapeOpen(false)
    if (!keep.includes('shapeStyle')) setShapeStyleOpen(false)
    if (!keep.includes('shapeFill')) setShapeFillOpen(false)
    if (!keep.includes('table')) setTableOpen(false)
    if (!keep.includes('layout')) setLayoutOpen(false)
    if (!keep.includes('translate')) setTranslateOpen(false)
    if (!keep.includes('arrange')) setArrangeOpen(false)
    if (!keep.includes('case')) setCaseOpen(false)
    if (!keep.includes('highlight')) setHighlightOpen(false)
    if (!keep.includes('spacing')) setSpacingOpen(false)
    if (!keep.includes('merge')) setMergeOpen(false)
    if (!keep.includes('insert')) setInsertDrop(null)
    if (!keep.includes('chart')) setChartDrop(null)
    if (!keep.includes('collapse')) setCollapseOpen(null)
    if (!keep.includes('pen')) setPenFlyout(null)
    if (!keep.includes('slideShow')) setSlideShowOpen(false)
    setSearchOpen(false)
  }, [])

  // Any ribbon popup open? Drives outside-press dismissal AND suspends the
  // ribbon-tabs window drag region (drag regions swallow mousedown, so a
  // press there could never dismiss otherwise)
  const anyPanelOpen =
    searchOpen ||
    tableOpen ||
    colorOpen ||
    translateOpen ||
    insertDrop != null ||
    fontOpen ||
    sizeOpen ||
    layoutOpen ||
    chartDrop != null ||
    arrangeOpen ||
    caseOpen ||
    highlightOpen ||
    spacingOpen ||
    mergeOpen ||
    slideShowOpen ||
    pictureBorderOpen ||
    changeShapeOpen ||
    shapeStyleOpen ||
    shapeFillOpen ||
    layoutPickOpen ||
    slideSizeOpen ||
    collapseOpen != null

  // Clicking elsewhere collapses every popup (the font color palette uses
  // onMouseDown without stealing focus, collapsing naturally when the edit
  // commits). The shared installer covers outside mousedown, window blur and
  // the shell app:chrome-pressed relay; panels survive via stopPropagation.
  useDismissablePopover(anyPanelOpen, closePanels)
  // Escape closes the popup and leaves the selection on the slide, and the text being edited, alone
  // (the search does so itself: the key is pressed in its field, which gets it first)
  useEscOverlay((anyPanelOpen && !searchOpen) || fileOpen, closePanels, true)

  // ── Responsive collapse (PowerPoint model): the collapsed set is a pure
  // function of the current width, never of resize history — a gallery shows
  // fewer cards, then pick the fewest COLLAPSE_ORDER groups whose folding lets
  // the full inline layout fit.
  // Expanded/collapsed widths are cached per group so the required width is
  // computable in every state (before the first fold the collapsed width is
  // an estimate, corrected by measurement as soon as the group first folds).
  const collapse = useRibbonCollapse(
    'ai-slides-ribbon-collapsed',
    {
      collapse: t('ribbonCollapse'),
      expand: t('ribbonExpand'),
      // ⌥⌘K / Ctrl+Alt+K: the icon-only middle density (docs parity, see #362)
      compact: t('ribbonCompact'),
      expandFull: t('ribbonExpand'),
    },
    { byDoubleClickOnly: true },
  )
  // what the tab's gallery has in use: the cards that fit are found anew when it changes
  const galleryPick =
    tab === 'transitions'
      ? transitions.info.kind
      : tab === 'animations'
        ? animations.current
        : tab === 'tableDesign'
          ? table.target?.table.styleId
          : tab === 'smartArtDesign'
            ? `${smartArt.node?.smartArt.layout} ${smartArt.node?.smartArt.style}`
            : null
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const inlineWidthsRef = useRef(new Map<string, number>())
  const collapsedWidthsRef = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    setCollapsedGroups([])
    setCollapseOpen(null)
  }, [tab])
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const order = COLLAPSE_ORDER[tab] ?? []
    if (!order.length) return
    const evaluate = () => {
      // hidden (collapsed ribbon): offsets read 0 and would poison the width caches
      if (!el.clientWidth) return
      const kids = Array.from(el.children) as HTMLElement[]
      if (!kids.length) return
      const ends = [kids[0]!, kids[kids.length - 1]!]
      const extent = () =>
        Math.max(...ends.map((k) => k.offsetLeft + k.offsetWidth)) -
        Math.min(...ends.map((k) => k.offsetLeft))
      const { paddingLeft, paddingRight } = getComputedStyle(el)
      const room = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
      // a gallery gives up cards before anything folds
      const gallery = el.querySelector('[data-fit-gallery]')
      if (gallery) fitGallery(gallery, () => extent() > room)
      let fullWidth = extent()
      // refresh width caches and normalize the measured extent to "all expanded"
      const saving = (g: string) =>
        Math.max(
          0,
          (inlineWidthsRef.current.get(g) ?? 240) - (collapsedWidthsRef.current.get(g) ?? 68),
        )
      for (const g of order) {
        const groupEl = el.querySelector<HTMLElement>(`[data-rbgroup="${g}"]`)
        if (!groupEl) continue
        if (collapsedGroups.includes(g)) {
          collapsedWidthsRef.current.set(g, groupEl.offsetWidth)
          fullWidth += saving(g)
        } else {
          inlineWidthsRef.current.set(g, groupEl.offsetWidth)
        }
      }
      // fewest folded groups whose savings make the layout fit `avail`
      const fitCount = (avail: number) => {
        let need = fullWidth
        let k = 0
        while (k < order.length && need > avail) {
          need -= saving(order[k]!)
          k++
        }
        return k
      }
      const mustCollapse = fitCount(room)
      // integer offset* measurements make the normalized width jitter by a
      // couple of px — demand a little real slack before unfolding so a
      // borderline width can't oscillate
      const next =
        mustCollapse >= collapsedGroups.length
          ? mustCollapse
          : Math.min(Math.max(fitCount(room - 8), mustCollapse), collapsedGroups.length)
      if (next !== collapsedGroups.length) setCollapsedGroups(order.slice(0, next))
    }
    evaluate()
    const ro = new ResizeObserver(evaluate)
    // group contents can change width without the body resizing (font loads,
    // locale, contextual controls) — watch every group as well, and those that
    // come later (the AI tools wait for the settings) as they come
    const watch = () => {
      ro.observe(el)
      el.querySelectorAll<HTMLElement>('.ribbon-group').forEach((g) => ro.observe(g))
    }
    watch()
    const added = new MutationObserver(watch)
    added.observe(el, { childList: true })
    return () => {
      added.disconnect()
      ro.disconnect()
    }
  }, [tab, collapsedGroups, galleryPick])

  // A tab that is no longer offered makes way for Home
  const prevContextTabs = useRef(contextTabs)
  useEffect(() => {
    const gone = prevContextTabs.current.filter((was) => !contextTabs.includes(was))
    prevContextTabs.current = contextTabs
    if (gone.length) setTab((cur) => (gone.includes(cur as ContextTab) ? 'home' : cur))
  }, [contextTabs])

  const handledTabRequest = useRef(0)
  useEffect(() => {
    if (!tabRequest || tabRequest.seq === handledTabRequest.current) return
    handledTabRequest.current = tabRequest.seq
    if (contextTabs.includes(tabRequest.tab)) setTab(tabRequest.tab)
  }, [tabRequest, contextTabs])

  /** Insert tab dropdown big button (click toggles, content stopPropagation) */
  const dropBig = (
    key: NonNullable<typeof insertDrop>,
    icon: ReactNode,
    label: string,
    title: string,
    content: ReactNode,
    disabled = !hasDoc,
  ) => (
    <div className="rb-drop-wrap">
      <button
        className={`rb-big ${insertDrop === key ? 'active' : ''}`}
        disabled={disabled}
        data-tip={title}
        onMouseDown={(e) => {
          e.stopPropagation()
          closeSiblingPanels(e, closePanels, 'insert')
        }}
        onClick={() => setInsertDrop((v) => (v === key ? null : key))}
      >
        <span className="rb-big-icon">
          {icon}
          <RbCaret />
        </span>
        <span>{label}</span>
      </button>
      {insertDrop === key && (
        <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
          {content}
        </div>
      )}
    </div>
  )
  // Apply a typed font size, as PowerPoint takes one: 1 to 4000 points, to the hundredth; anything
  // else changes nothing. While text is edited, it goes to the selection saved when the input took
  // the focus (returnToText)
  const commitSizeDraft = () => {
    const pt = Number((sizeDraft ?? '').normalize('NFKC').replace(',', '.') || NaN)
    if (pt >= FONT_SIZE_PT_MIN && pt <= FONT_SIZE_PT_MAX) onFontSize(Math.round(pt * 100) / 100)
  }

  // Apply a free-typed font name, to the same as commitSizeDraft
  const commitFontDraft = (name?: string) => {
    const v = (name ?? fontDraft ?? '').trim()
    if (!v) return
    onFontFamily(v)
  }

  // Custom font color via the native picker: debounced (the picker fires onChange
  // continuously while dragging)
  const customColorTimer = useRef<number | null>(null)
  const onCustomTextColor = (value: string) => {
    const hex = value.toUpperCase()
    setLastColor(hex)
    if (customColorTimer.current) window.clearTimeout(customColorTimer.current)
    customColorTimer.current = window.setTimeout(() => {
      if (editing) onTextColor(hex)
      else onElementTextColor(hex)
    }, 200)
  }

  // Custom bullet color via the native picker: same debounce as font color
  const bulletColorTimer = useRef<number | null>(null)
  const onCustomBulletColor = (value: string) => {
    const hex = value.toUpperCase()
    setLastBulletColor(hex)
    if (bulletColorTimer.current) window.clearTimeout(bulletColorTimer.current)
    bulletColorTimer.current = window.setTimeout(() => onParagraphFormat({ bulletColor: hex }), 200)
  }

  // One-time acknowledgement before whole-document AI rewrites:
  // Spelling / Translate send the full deck to the agent, consume credits and may
  // rewrite every slide — say so once before the first run.
  const confirmAiRewrite = () => {
    if (localStorage.getItem(AI_REWRITE_ACK_KEY) === '1') return true
    if (!window.confirm(t('ribbonAiRewriteConfirm'))) return false
    localStorage.setItem(AI_REWRITE_ACK_KEY, '1')
    return true
  }

  // Format buttons use onMouseDown+preventDefault, avoiding stealing contentEditable focus and triggering a commit
  const fmtBtn = (cmd: FormatCmd, label: ReactNode, title: string, className?: string) => {
    const live = formatCmdLive(cmd, editing, hasTextSelection)
    return (
      <button
        className={`rb-icon${className ? ` ${className}` : ''}`}
        disabled={!live}
        data-tip={live ? title : t('ribbonEditableHint', { title })}
        aria-label={title}
        onMouseDown={(e) => {
          e.preventDefault()
          if (live) onFormat(cmd)
        }}
      >
        {label}
      </button>
    )
  }

  const tabCtx: RibbonTabCtx = {
    contextElementType,
    aiOn,
    aiOpen,
    brushMode,
    canDistribute,
    canMatchSize,
    onChangeCase,
    onHighlight,
    onLetterSpacing,
    selectionPaneOpen,
    onToggleSelectionPane,
    canPaste,
    closePanels,
    curBulletChar,
    curAlign,
    curRtl,
    curFontFamily,
    curFontSizeMixed,
    curFontSizePt,
    currentSlide,
    deckEmpty,
    editing,
    formatOpen,
    hasBrushFormat,
    hasDoc,
    hasSelection,
    hasTextSelection,
    layouts,
    layoutSize,
    onAddSection,
    onAddSlide,
    onAddSlideWithLayout,
    onAiPreset,
    onAlign,
    onDirection,
    onArrange,
    onFlip,
    onCopy,
    onCut,
    onElementTextColor,
    onFindReplace,
    onFontFamily,
    onFontSize,
    onFormat,
    onFormatBrushClick,
    onFormatBrushDoubleClick,
    onPickShape,
    onInsertChart,
    onInsertField,
    onInsertIcon,
    onInsertImage,
    onInsertMedia,
    onRecordAudio,
    onInsertModel3d,
    onScreenshot,
    onInsertSmartArt,
    smartArt,
    onInsertTable,
    onInsertWordArt,
    onOpenZoom,
    hasSections,
    onNewComment,
    onOpenHeaderFooter,
    onOpenLink,
    onOpenAction,
    onParagraphFormat,
    onPaste,
    onResetLayout,
    onSetLayout,
    onSlideShow: show.onSlideShow,
    onTextColor,
    onTextToggle,
    onToggleAi,
    onToggleFormat,
    onToggleScreenRecord,
    recording,
    slideCount,
    table,
    text,
    zoom,
    arrangeOpen,
    caseOpen,
    highlightOpen,
    spacingOpen,
    collapseOpen,
    collapsedGroups,
    colorOpen,
    commitFontDraft,
    commitSizeDraft,
    dropBig,
    fontDraft,
    setFontDraft,
    fmtBtn,
    fontOpen,
    iconColor,
    insertDrop,
    lastBulletColor,
    lastColor,
    layoutOpen,
    layoutPickOpen,
    onCustomBulletColor,
    onCustomTextColor,
    setArrangeOpen,
    setCaseOpen,
    setHighlightOpen,
    setSpacingOpen,
    setCollapseOpen,
    setColorOpen,
    setFontOpen,
    setIconColor,
    setInsertDrop,
    setLastColor,
    setLayoutOpen,
    setLayoutPickOpen,
    setSizeDraft,
    setSizeOpen,
    setSlideShowFromStart,
    setSlideShowOpen,
    setTableDialogOpen,
    setTableHover,
    setTableOpen,
    sizeDraft,
    sizeOpen,
    slideShowFromStart,
    slideShowOpen,
    t,
    tableDialogOpen,
    tableHover,
    tableOpen,
  }

  /** From the search: goes to the tab of the command and presses its button there */
  const runCommand = async (command: Command) => {
    const inFile = command.tab === 'file'
    if (inFile) setFileOpen(true)
    else {
      collapse.onTabPress(tab === command.tab)
      setTab(command.tab)
    }
    const root = () =>
      inFile
        ? (collapse.rootRef.current?.querySelector<HTMLElement>('.file-menu') ?? null)
        : bodyRef.current
    const done = await pressCommand(command, root, lang)
    if (done !== 'done') onStatus(t('ribbonSearchOff', { name: shortName(lang, command.name) }))
  }

  return (
    <div className={`ribbon ${collapse.rootClass}`} ref={collapse.rootRef}>
      <div
        className={`ribbon-tabs ${IN_TAB ? '' : IS_MAC ? 'ribbon-tabs-mac' : 'ribbon-tabs-win'}${
          anyPanelOpen ? ' ribbon-tabs-nodrag' : ''
        }`}
        onDoubleClick={collapse.onTabsDoubleClick}
      >
        {!IS_MAC && (
          <div className="file-tab-wrap">
            <button
              className={`ribbon-tab ribbon-tab-file ${fileOpen ? 'open' : ''}`}
              onMouseDown={(e) => {
                e.stopPropagation()
                closeSiblingPanels(e, closePanels, 'file')
              }}
              onClick={() => setFileOpen((v) => !v)}
            >
              {t('ribbonTabFile')}
            </button>
            {fileOpen && (
              <div className="file-menu">
                <button
                  onClick={() => {
                    setFileOpen(false)
                    onOpen()
                  }}
                >
                  {t('ribbonFileOpen')} <span className="file-menu-key">Ctrl+O</span>
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onSave()
                  }}
                >
                  {t('ribbonFileSave')} <span className="file-menu-key">Ctrl+S</span>
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onSaveAs()
                  }}
                >
                  {t('ribbonFileSaveAs')} <span className="file-menu-key">Ctrl+Shift+S</span>
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onExportPdf()
                  }}
                >
                  {t('ribbonFileExportPdf')}
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onExportVideo()
                  }}
                >
                  {t('ribbonFileExportVideo')}
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onPrint()
                  }}
                >
                  {t('ribbonFilePrint')} <span className="file-menu-key">Ctrl+P</span>
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onExportImages()
                  }}
                >
                  {t('ribbonFileExportImages')}
                </button>
                <button
                  disabled={!hasDoc}
                  onClick={() => {
                    setFileOpen(false)
                    onExportImagesJpg()
                  }}
                >
                  {t('ribbonFileExportImagesJpg')}
                </button>
              </div>
            )}
          </div>
        )}
        <button
          className="qa-btn"
          data-tip={t('ribbonSaveTip')}
          aria-label={t('ribbonSaveTip')}
          disabled={!dirty}
          onClick={onSave}
        >
          <IconSave size={16} />
        </button>
        {/* onMouseDown+preventDefault like the format buttons: keep contentEditable focus so undo/redo reaches
            the active text edit. onClick with detail===0 covers keyboard activation (Enter/Space emit only click). */}
        <button
          className="qa-btn"
          data-tip={t('ribbonUndo')}
          aria-label={t('ribbonUndo')}
          disabled={!hasDoc || (!canUndo && !editing)}
          onMouseDown={(e) => {
            e.preventDefault()
            onUndo()
          }}
          onClick={(e) => {
            if (e.detail === 0) onUndo()
          }}
        >
          <IconUndo size={16} />
        </button>
        <button
          className="qa-btn"
          data-tip={t('ribbonRedo')}
          aria-label={t('ribbonRedo')}
          disabled={!hasDoc || (!canRedo && !editing)}
          onMouseDown={(e) => {
            e.preventDefault()
            onRedo()
          }}
          onClick={(e) => {
            if (e.detail === 0) onRedo()
          }}
        >
          <IconRedo size={16} />
        </button>
        {onQuickPrint && (
          <QuickPrintButton
            lang={lang}
            disabled={!hasDoc}
            listPrinters={listPrinters}
            prefStore={quickPrintPrefStore}
            getPageCount={getPrintPageCount}
            onOpenDialog={onPrint}
            onQuickPrint={onQuickPrint}
            onNoPrinter={onQuickPrintNotice}
          />
        )}
        <label
          className={`autosave-toggle ${autoSave ? 'on' : ''}`}
          data-tip={t('ribbonAutoSaveTip')}
        >
          <span className="autosave-knob" />
          <span className="autosave-text">{t('ribbonAutoSave')}</span>
          <input
            type="checkbox"
            checked={autoSave}
            onChange={(e) => onAutoSaveChange(e.target.checked)}
          />
        </label>
        <span className="qa-sep" aria-hidden="true" />
        {TABS.filter((tb) => tb !== 'file').map((tb) => (
          <button
            key={tb}
            className={`ribbon-tab ${collapse.tabClass(tab === tb)}`}
            data-tip={collapse.tabTip(tab === tb)}
            // the text being typed keeps the caret, for the tools of the other tab
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              collapse.onTabPress(tab === tb)
              setTab(tb)
              setFileOpen(false)
            }}
          >
            {t(TAB_LABEL[tb])}
          </button>
        ))}
        {contextTabs.map((contextTab) => (
          <button
            key={contextTab}
            className={`ribbon-tab ribbon-tab-context ${collapse.tabClass(tab === contextTab)}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              collapse.onTabPress(tab === contextTab)
              setTab(contextTab)
            }}
            data-tip={collapse.tabTip(tab === contextTab) ?? t(TAB_LABEL[contextTab])}
          >
            {t(TAB_LABEL[contextTab])}
          </button>
        ))}
        <span className="ribbon-tabs-spacer" />
        <CommandSearch
          open={searchOpen}
          setOpen={(open) => {
            if (open) closePanels()
            setSearchOpen(open)
          }}
          tabs={hasDoc ? [...TABS, ...contextTabs] : ['file']}
          aiOn={aiOn}
          onRun={(command) => void runCommand(command)}
          onAskAi={onAskAi}
        />
      </div>

      <div className="ribbon-body" data-ribbon-body="" ref={bodyRef}>
        {tab === 'home' ? (
          <RibbonHomeTab rb={tabCtx} />
        ) : tab === 'insert' ? (
          <RibbonInsertTab rb={tabCtx} />
        ) : tab === 'draw' ? (
          (() => {
            // Draw tab: tool buttons, then a tray of ready pens.
            // Clicking a pen picks it up; clicking the held pen opens its
            // color/width flyout; customisations stick to that pen preset.
            const applyPenPreset = (preset: PenPreset) => {
              // onInkTool toggles back to 'select' when the active tool is re-picked;
              // only switch when it actually differs so editing color/width (or swapping
              // to another pen of the same kind) never drops the pen
              if (inkTool !== preset.kind) onInkTool(preset.kind)
              if (preset.kind === 'pen')
                onInkPen({ ...inkPen, color: preset.color, width: preset.width })
              else onInkHighlighter({ ...inkHighlighter, color: preset.color, width: preset.width })
            }
            const updatePenPreset = (
              index: number,
              patch: Partial<Pick<PenPreset, 'color' | 'width'>>,
            ) => {
              const next = penPresets.map((p, i) => (i === index ? { ...p, ...patch } : p))
              setPenPresets(next)
              applyPenPreset(next[index])
            }
            // Color swatches + width dots editing one pen preset (same controls as
            // apps/docs DrawTab); shown inline for the selected pen and reused by the
            // held-pen flyout
            const renderInkSettings = (index: number) => {
              const preset = penPresets[index]!
              const widths = preset.kind === 'highlighter' ? HIGHLIGHTER_WIDTHS : PEN_WIDTHS
              return (
                <div className="ink-settings">
                  <div className="ink-swatches">
                    {INK_COLORS.map((hex) => (
                      <button
                        key={hex}
                        className={`ink-swatch ${preset.color === hex ? 'active' : ''}`}
                        style={{ background: `#${hex}` }}
                        data-tip={`#${hex}`}
                        aria-label={`#${hex}`}
                        disabled={!hasDoc}
                        onClick={() => updatePenPreset(index, { color: hex })}
                      />
                    ))}
                  </div>
                  <div className="ink-widths">
                    {widths.map((w) => (
                      <button
                        key={w}
                        className={`ink-width ${preset.width === w ? 'active' : ''}`}
                        data-tip={t('ribbonInkWidthTip', { w })}
                        aria-label={t('ribbonInkWidthTip', { w })}
                        disabled={!hasDoc}
                        onClick={() => updatePenPreset(index, { width: w })}
                      >
                        <span
                          className="ink-width-dot"
                          style={{
                            width: Math.min(16, w * 2 + 2),
                            height: Math.min(16, w * 2 + 2),
                            background: `#${preset.color}`,
                          }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )
            }
            return (
              <>
                <Group label={t('ribbonGroupDrawTools')}>
                  <button
                    className={`rb-big ${inkTool === 'select' ? 'active' : ''}`}
                    disabled={!hasDoc}
                    data-tip={t('ribbonSelectTip')}
                    onClick={() => {
                      setPenFlyout(null)
                      onInkTool('select')
                    }}
                  >
                    <span className="rb-big-icon">
                      <IconCursor size={BIG} />
                    </span>
                    <span>{t('ribbonGroupSelect')}</span>
                  </button>
                  <EraserButton
                    rb={tabCtx}
                    hasDoc={hasDoc}
                    on={inkTool === 'eraser'}
                    kind={inkEraser}
                    onToggle={() => {
                      setPenFlyout(null)
                      onInkTool('eraser')
                    }}
                    onKind={(kind) => {
                      setPenFlyout(null)
                      onInkEraser(kind)
                    }}
                  />
                  <button
                    className={`rb-big ${inkTool === 'lasso' ? 'active' : ''}`}
                    disabled={!hasDoc}
                    data-tip={t('ribbonLassoSelectTip')}
                    onClick={() => {
                      setPenFlyout(null)
                      onInkTool('lasso')
                    }}
                  >
                    <span className="rb-big-icon">
                      <IconLasso size={BIG} />
                    </span>
                    <span>{t('ribbonLassoSelect')}</span>
                  </button>
                </Group>
                <div className="ribbon-sep" />
                <Group label={t('ribbonGroupPenStyle')}>
                  <div className="pen-tray">
                    {penPresets.map((preset, i) => {
                      const held = selectedPen === i && inkTool === preset.kind
                      return (
                        <button
                          key={i}
                          className={`pen-btn ${held ? 'down' : ''}`}
                          disabled={!hasDoc}
                          data-tip={
                            preset.kind === 'pen' ? t('ribbonPenTip') : t('ribbonHighlighterTip')
                          }
                          aria-label={
                            preset.kind === 'pen' ? t('ribbonPenTip') : t('ribbonHighlighterTip')
                          }
                          onClick={(event) => {
                            if (held) {
                              const rect = event.currentTarget.getBoundingClientRect()
                              setPenFlyout(
                                penFlyout?.index === i
                                  ? null
                                  : {
                                      index: i,
                                      x: Math.round(rect.left),
                                      y: Math.round(rect.bottom + 6),
                                    },
                              )
                            } else {
                              setSelectedPen(i)
                              setPenFlyout(null)
                              applyPenPreset(preset)
                            }
                          }}
                        >
                          <PenThumb kind={preset.kind} color={preset.color} />
                        </button>
                      )
                    })}
                  </div>
                  {renderInkSettings(selectedPen)}
                </Group>
                <div className="ribbon-sep" />
                <Group label={t('ribbonGroupClear')}>
                  <button
                    className="rb-big"
                    disabled={!hasDoc || inkCount === 0}
                    data-tip={t('ribbonEraseAllTip')}
                    onClick={onInkClearAll}
                  >
                    <span className="rb-big-icon">
                      <IconEraser size={BIG} />
                    </span>
                    <span>{t('ribbonEraseAll')}</span>
                  </button>
                </Group>
                {penFlyout && (
                  <>
                    <div className="pen-flyout-backdrop" onClick={() => setPenFlyout(null)} />
                    <div className="pen-flyout" style={{ left: penFlyout.x, top: penFlyout.y }}>
                      {renderInkSettings(penFlyout.index)}
                    </div>
                  </>
                )}
              </>
            )
          })()
        ) : tab === 'design' ? (
          <>
            <Group label={t('ribbonGroupThemes')}>
              <div className="theme-gallery">
                {THEME_PRESETS.map((tp) => (
                  <button
                    key={tp.id}
                    className="theme-card"
                    disabled={!hasDoc}
                    data-tip={t('ribbonApplyThemeTip', { name: themeDisplayName(tp, t) })}
                    onClick={() => onApplyTheme(tp)}
                    style={{ background: `#${tp.colors.lt1}`, color: `#${tp.colors.dk1}` }}
                  >
                    <span className="theme-card-aa" style={{ fontFamily: tp.majorFont }}>
                      Aa
                    </span>
                    <span className="theme-card-dots">
                      {['accent1', 'accent2', 'accent3', 'accent4'].map((k) => (
                        <span
                          key={k}
                          className="theme-card-dot"
                          style={{ background: `#${tp.colors[k]}` }}
                        />
                      ))}
                    </span>
                    <span className="theme-card-name">{themeDisplayName(tp, t)}</span>
                  </button>
                ))}
              </div>
              <RibbonThemeColors
                rb={tabCtx}
                colors={themeColors}
                nameOf={(name) => {
                  const preset = THEME_PRESETS.find((tp) => tp.name === name)
                  if (preset) return themeDisplayName(preset, t)
                  return name === 'Grayscale' ? t('ribbonPicGrayscale') : name
                }}
              />
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupBackground')}>
              <button
                className="rb-big"
                disabled={!hasDoc}
                onClick={onFormatBackground}
                data-tip={t('ribbonFormatBackgroundTip')}
              >
                <span className="rb-big-icon">
                  <IconPageColor size={BIG} />
                </span>
                <span>{t('ribbonFormatBackground')}</span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupCustomize')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${slideSizeOpen ? 'active' : ''}`}
                  disabled={!hasDoc}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'slideSize')
                  }}
                  onClick={() => {
                    if (!slideSizeOpen) void getSlideSize().then(setDeckSize)
                    setSlideSizeOpen((v) => !v)
                  }}
                  data-tip={t('ribbonSlideSizeTip')}
                >
                  <span className="rb-big-icon">
                    <IconPageSize size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonSlideSize')}</span>
                </button>
                {slideSizeOpen && (
                  <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                    {(
                      [
                        ['16:9', t('ribbonSlideSize169')],
                        ['4:3', t('ribbonSlideSize43')],
                        ['A4', t('ribbonSlideSizeA4')],
                        ['A3', t('ribbonSlideSizeA3')],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        className={
                          deckSize && matchSlideSizePreset(deckSize) === key ? 'active' : ''
                        }
                        onClick={() => {
                          setSlideSizeOpen(false)
                          // a preset keeps the deck's orientation
                          const { cx, cy } = presetSize(key, !!deckSize && isPortrait(deckSize))
                          onSlideSize(cx, cy)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <div className="rb-menu-sep" />
                    {(
                      [
                        [false, t('ribbonSlideSizeLandscape')],
                        [true, t('ribbonSlideSizePortrait')],
                      ] as const
                    ).map(([portrait, label]) => (
                      <button
                        key={label}
                        className={deckSize && isPortrait(deckSize) === portrait ? 'active' : ''}
                        disabled={!deckSize}
                        onClick={() => {
                          setSlideSizeOpen(false)
                          if (deckSize && isPortrait(deckSize) !== portrait)
                            onSlideSize(deckSize.cy, deckSize.cx)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <div className="rb-menu-sep" />
                    <button
                      onClick={() => {
                        setSlideSizeOpen(false)
                        onCustomSlideSize()
                      }}
                    >
                      {t('ribbonSlideSizeCustom')}
                    </button>
                    <button
                      className={
                        deckSize &&
                        defaultNewSlideSize()?.cx === deckSize.cx &&
                        defaultNewSlideSize()?.cy === deckSize.cy
                          ? 'active'
                          : ''
                      }
                      disabled={!deckSize}
                      onClick={() => {
                        setSlideSizeOpen(false)
                        if (deckSize) saveDefaultNewSlideSize(deckSize)
                      }}
                    >
                      {t('ribbonSlideSizeUseForNew')}
                    </button>
                  </div>
                )}
              </div>
            </Group>
          </>
        ) : tab === 'transitions' ? (
          <RibbonTransitionsTab rb={tabCtx} tab={transitions} />
        ) : tab === 'animations' ? (
          <RibbonAnimationsTab rb={tabCtx} tab={animations} />
        ) : tab === 'slideShow' ? (
          <RibbonShowTab rb={tabCtx} tab={show} />
        ) : tab === 'review' ? (
          <>
            <Group label={documentPasswordText(lang).title}>
              <button className="rb-big" disabled={!hasDoc} onClick={onOpenPassword}>
                <span className="rb-big-icon">
                  <IconLock size={BIG} />
                </span>
                <span>{documentPasswordText(lang).title}</span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('appLangTitle')}>
              <button
                className="rb-big"
                disabled={!hasDoc}
                data-tip={t('appLangNote')}
                onClick={onOpenLanguage}
              >
                <span className="rb-big-icon">
                  <IconLanguage size={BIG} />
                </span>
                <span>{t('appLangTitle')}</span>
              </button>
              <button className="rb-big" onClick={text.openAutoCorrect}>
                <span className="rb-big-icon">
                  <IconAutoCorrect size={BIG} />
                </span>
                <span>{t('appAcTabAutoCorrect')}</span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            {/* both proofing tools are AI runs: gone while AI is turned off */}
            {aiOn && (
              <>
                <Group label={t('ribbonGroupProofing')}>
                  <button
                    className="rb-big"
                    disabled={!hasDoc}
                    data-tip={`${t('ribbonSpellCheckTip')} — ${t('ribbonAiCreditNote')}`}
                    onClick={() => {
                      if (confirmAiRewrite()) onAiPreset(t('ribbonSpellCheckPrompt'))
                    }}
                  >
                    <span className="rb-big-icon">
                      <span className="ai-feature-icon" aria-hidden="true">
                        <img src={iconSpelling} width={22} height={22} alt="" />
                      </span>
                    </span>
                    <span>{t('ribbonSpellCheck')}</span>
                  </button>
                  <div className="rb-drop-wrap">
                    <button
                      className={`rb-big ${translateOpen ? 'active' : ''}`}
                      disabled={!hasDoc}
                      data-tip={`${t('ribbonTranslateTip')} — ${t('ribbonAiCreditNote')}`}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        closeSiblingPanels(e, closePanels, 'translate')
                      }}
                      onClick={() => setTranslateOpen((v) => !v)}
                    >
                      <span className="rb-big-icon">
                        <span className="ai-feature-icon" aria-hidden="true">
                          <img src={iconTranslate} width={22} height={22} alt="" />
                        </span>
                        <RbCaret />
                      </span>
                      <span>{t('ribbonTranslate')}</span>
                    </button>
                    {translateOpen && (
                      <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                        {TRANSLATE_TARGETS.map((lang) => (
                          <button
                            key={lang}
                            onClick={() => {
                              setTranslateOpen(false)
                              if (confirmAiRewrite()) {
                                onAiPreset(t('ribbonTranslatePrompt', { lang: t(lang) }))
                              }
                            }}
                          >
                            {t(lang)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </Group>
                <div className="ribbon-sep" />
              </>
            )}
            <Group label={t('ribbonGroupAccessibility')}>
              <button
                className={`rb-big ${accessibilityOpen ? 'active' : ''}`}
                disabled={!hasDoc}
                aria-pressed={accessibilityOpen}
                onClick={onToggleAccessibility}
                data-tip={t('ribbonAccessibilityTip')}
              >
                <span className="rb-big-icon">
                  <IconAccessibility size={BIG} />
                </span>
                <span>{t('paneA11yPane')}</span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupComments')}>
              <button
                className="rb-big"
                disabled={!hasDoc}
                onClick={onNewComment}
                data-tip={t('ribbonNewCommentTip')}
              >
                <span className="rb-big-icon">
                  <IconComment size={BIG} />
                </span>
                <span>{t('ribbonNewComment')}</span>
              </button>
              <button
                className={`rb-big ${commentsOpen ? 'active' : ''}`}
                disabled={!hasDoc}
                onClick={onToggleComments}
                data-tip={t('ribbonCommentsPaneTip')}
              >
                <span className="rb-big-icon">
                  <IconNavPane size={BIG} />
                </span>
                <span>
                  {t('ribbonCommentsPane')}
                  {commentCount > 0 ? t('ribbonCountSuffix', { n: commentCount }) : ''}
                </span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('paneCmpPane')}>
              <button
                className={`rb-big ${compareOpen ? 'active' : ''}`}
                disabled={!hasDoc}
                aria-pressed={compareOpen}
                onClick={onToggleCompare}
                data-tip={t('ribbonCompareTip')}
              >
                <span className="rb-big-icon">
                  <IconCompare size={BIG} />
                </span>
                <span>{t('paneCmpPane')}</span>
              </button>
            </Group>
          </>
        ) : tab === 'view' ? (
          <RibbonViewTab
            rb={tabCtx}
            tab={{
              view,
              viewMode,
              onViewMode,
              onMaster,
              onZoom,
              onZoomFit,
              showRuler,
              onToggleRuler,
              showNotes,
              onToggleNotes,
              showThumbs,
              onToggleThumbs,
            }}
          />
        ) : tab === 'tableDesign' ? (
          <RibbonTableDesignTab rb={tabCtx} />
        ) : tab === 'tableLayout' ? (
          <RibbonTableLayoutTab rb={tabCtx} />
        ) : tab === 'smartArtDesign' ? (
          <RibbonSmartArtTab rb={tabCtx} />
        ) : tab === 'chartDesign' ? (
          <>
            {/* Chart Design group order: chart layout | chart styles | data | type */}
            <Group label={t('ribbonGroupChartLayouts')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${chartDrop === 'elements' ? 'active' : ''}`}
                  disabled={!onEditChart}
                  data-tip={t('ribbonAddChartElementTip')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'chart')
                  }}
                  onClick={() => setChartDrop((v) => (v === 'elements' ? null : 'elements'))}
                >
                  <span className="rb-big-icon">
                    <IconAddChartElement size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonAddChartElement')}</span>
                </button>
                {chartDrop === 'elements' && (
                  <div
                    className="rb-drop rb-chart-elem-drop"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div className="rb-drop-title">{t('ribbonChartTitle')}</div>
                    <div className="rb-row">
                      <input
                        ref={chartTitleRef}
                        className="rb-input-sm"
                        defaultValue={contextChartStyle?.title ?? ''}
                        placeholder={t('ribbonEmptyHidden')}
                      />
                      <button
                        className="rb-icon"
                        onClick={() =>
                          onEditChart?.({ title: chartTitleRef.current?.value.trim() ?? '' })
                        }
                      >
                        {t('ribbonApply')}
                      </button>
                    </div>
                    <div className="rb-drop-title">{t('ribbonAxisTitles')}</div>
                    <label className="rb-row">
                      <span className="rb-label">{t('ribbonCatAxis')}</span>
                      <input
                        ref={catAxisRef}
                        className="rb-input-sm"
                        defaultValue={contextChartStyle?.catAxisTitle ?? ''}
                        placeholder={t('ribbonEmptyHidden')}
                      />
                    </label>
                    <label className="rb-row">
                      <span className="rb-label">{t('ribbonValAxis')}</span>
                      <input
                        ref={valAxisRef}
                        className="rb-input-sm"
                        defaultValue={contextChartStyle?.valAxisTitle ?? ''}
                        placeholder={t('ribbonEmptyHidden')}
                      />
                    </label>
                    <div className="rb-row">
                      <button
                        className="rb-icon"
                        onClick={() =>
                          onEditChart?.({
                            catAxisTitle: catAxisRef.current?.value.trim() ?? '',
                            valAxisTitle: valAxisRef.current?.value.trim() ?? '',
                          })
                        }
                      >
                        {t('ribbonApply')}
                      </button>
                    </div>
                    <div className="rb-drop-title">{t('ribbonLegend')}</div>
                    <div className="rb-row">
                      {(
                        [
                          ['none', t('ribbonNone')],
                          ['b', t('ribbonLegendBottom')],
                          ['t', t('ribbonLegendTop')],
                          ['r', t('ribbonLegendRight')],
                          ['l', t('ribbonLegendLeft')],
                        ] as const
                      ).map(([pos, label]) => (
                        <button
                          key={pos}
                          className={`rb-icon ${(contextChartStyle?.legendPos ?? 'b') === pos ? 'active' : ''}`}
                          disabled={chartEx}
                          onClick={() => onEditChart?.({ legendPos: pos })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="rb-drop-title">{t('ribbonElementToggles')}</div>
                    <div className="rb-row">
                      <button
                        className={`rb-icon ${contextChartStyle?.dataLabels ? 'active' : ''}`}
                        disabled={chartEx || surfaceChart}
                        onClick={() =>
                          onEditChart?.({ dataLabels: !contextChartStyle?.dataLabels })
                        }
                      >
                        {t('ribbonDataLabels')}
                      </button>
                      <button
                        className={`rb-icon ${contextChartStyle?.gridlines ? 'active' : ''}`}
                        disabled={chartEx}
                        onClick={() => onEditChart?.({ gridlines: !contextChartStyle?.gridlines })}
                      >
                        {t('ribbonGridlines')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${chartDrop === 'layouts' ? 'active' : ''}`}
                  disabled={!onEditChart || chartEx || surfaceChart}
                  data-tip={t('ribbonQuickLayout')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'chart')
                  }}
                  onClick={() => setChartDrop((v) => (v === 'layouts' ? null : 'layouts'))}
                >
                  <span className="rb-big-icon">
                    <IconQuickLayout size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonQuickLayout')}</span>
                </button>
                {chartDrop === 'layouts' && (
                  <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                    {quickLayoutsFor(contextChartStyle ?? null).map((layout) => (
                      <button
                        key={layout.n}
                        className={
                          quickLayoutActive(layout, contextChartStyle ?? null) ? 'active' : ''
                        }
                        onClick={() => {
                          setChartDrop(null)
                          onEditChart?.(
                            quickLayoutOp(layout, contextChartStyle ?? null, {
                              title: t('ribbonChartTitle'),
                              axisTitle: t('ribbonAxisTitlePlaceholder'),
                            }),
                          )
                        }}
                      >
                        {t('ribbonQuickLayoutN', { n: layout.n })}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupChartStyles')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${chartDrop === 'colors' ? 'active' : ''}`}
                  disabled={!onEditChart || noSeriesColors}
                  data-tip={t('ribbonChangeColorsTip')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'chart')
                  }}
                  onClick={() => setChartDrop((v) => (v === 'colors' ? null : 'colors'))}
                >
                  <span className="rb-big-icon">
                    <IconChartColors size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonChangeColors')}</span>
                </button>
                {chartDrop === 'colors' && (
                  <div
                    className="rb-drop rb-chart-colors-drop"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {(
                      chartColorSchemes ??
                      CHART_COLOR_SCHEME_UI.map((s) => ({ ...s, label: t(s.label) }))
                    ).map((s) => (
                      <button
                        key={s.key}
                        className="rb-chart-scheme-card"
                        data-tip={s.label}
                        onClick={() => {
                          setChartDrop(null)
                          onEditChart?.({ colorScheme: s.key })
                        }}
                      >
                        <span className="rb-chart-scheme-swatches">
                          {s.colors.slice(0, 4).map((c) => (
                            <span
                              key={c}
                              className="rb-chart-scheme-dot"
                              style={{ background: c }}
                            />
                          ))}
                        </span>
                        <span className="rb-chart-scheme-label">{s.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="rb-chart-style-row">
                {CHART_STYLE_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    className={`rb-chart-style-card ${chartPresetActive(contextChartStyle, p) ? 'active' : ''}`}
                    data-tip={t(p.label)}
                    disabled={!onEditChart || chartEx || surfaceChart}
                    onClick={() => onEditChart?.({ ...p.style })}
                  >
                    <ChartStyleThumb kind={contextChartStyle?.kind} style={p.style} />
                    <span className="rb-chart-scheme-label">{t(p.label)}</span>
                  </button>
                ))}
              </div>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupData')}>
              <button
                className="rb-big"
                data-tip={t('ribbonSwitchRowColTip')}
                disabled={
                  !onEditChart || chartEx || readsColumnsByPosition(contextChartStyle?.presetKind)
                }
                onClick={() => onEditChart?.({ switchRowCol: true })}
              >
                <span className="rb-big-icon">
                  <IconSwitchRowCol size={BIG} />
                </span>
                <span>{t('ribbonSwitchRowCol')}</span>
              </button>
              <button
                className="rb-big"
                data-tip={t('ribbonEditDataTip')}
                disabled={!onOpenChartDataDialog}
                onClick={onOpenChartDataDialog}
              >
                <span className="rb-big-icon">
                  <IconEditChartData size={BIG} />
                </span>
                <span>{t('ribbonEditData')}</span>
              </button>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupType')}>
              <button
                className="rb-big"
                disabled={!onEditChart}
                data-tip={t('ribbonChangeChartType')}
                onClick={() => setChartTypeDlgOpen(true)}
              >
                <span className="rb-big-icon">
                  <IconChangeChartType size={BIG} />
                </span>
                <span>{t('ribbonChangeChartType')}</span>
              </button>
            </Group>
            {chartTypeDlgOpen && (
              <ChartTypeDialog
                info={contextChartStyle}
                onClose={() => setChartTypeDlgOpen(false)}
                onConfirm={(kind) => {
                  setChartTypeDlgOpen(false)
                  onEditChart?.({ kind })
                }}
              />
            )}
          </>
        ) : tab === 'pictureFormat' ? (
          <RibbonPictureTab
            rb={tabCtx}
            tab={{
              tools: pictures,
              canCutout: !!contextPictureCanCutout,
              onCutout: onPictureCutout,
              onReplace: onPictureReplace,
              onRotate: onPictureRotate,
              stroke: contextPictureStroke ?? null,
              onStroke: onPictureStroke,
              commitBorder: commitPictureBorder,
              dropBorder: dropPictureBorder,
            }}
          />
        ) : tab === 'model3dFormat' ? (
          <RibbonModel3dTab rb={tabCtx} model={model3d} onAltText={pictures.altText} />
        ) : tab === 'playback' && media ? (
          <RibbonPlaybackTab rb={tabCtx} tab={media} />
        ) : tab === 'shapeFormat' ? (
          <>
            <Group label={t('ribbonShapes')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${changeShapeOpen ? 'active' : ''}`}
                  disabled={!onChangeShape}
                  data-tip={t('ribbonChangeShape')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'changeShape')
                  }}
                  onClick={() => setChangeShapeOpen((v) => !v)}
                >
                  <span className="rb-big-icon">
                    <IconShapes size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonChangeShape')}</span>
                </button>
                {changeShapeOpen && (
                  <div className="rb-drop" onMouseDown={(e) => e.stopPropagation()}>
                    <ShapeGalleryContent
                      onPick={(prst) => {
                        setChangeShapeOpen(false)
                        onChangeShape?.(prst)
                      }}
                    />
                  </div>
                )}
              </div>
              {onMergeShapes && (
                <div className="rb-drop-wrap">
                  <button
                    className={`rb-big ${mergeOpen ? 'active' : ''}`}
                    disabled={!canMergeShapes}
                    data-tip={
                      canMergeShapes ? t('ribbonMergeShapesTip') : t('ribbonMergeShapesHint')
                    }
                    onMouseDown={(e) => {
                      e.stopPropagation()
                      closeSiblingPanels(e, closePanels, 'merge')
                    }}
                    onClick={() => setMergeOpen((v) => !v)}
                  >
                    <span className="rb-big-icon">
                      <IconMergeShapes size={BIG} />
                      <RbCaret />
                    </span>
                    <span>{t('ribbonMergeShapes')}</span>
                  </button>
                  {mergeOpen && (
                    <div className="rb-drop rb-menu" onMouseDown={(e) => e.stopPropagation()}>
                      {(
                        [
                          ['union', t('ribbonMergeUnion')],
                          ['combine', t('ribbonMergeCombine')],
                          ['fragment', t('ribbonMergeFragment')],
                          ['intersect', t('ribbonMergeIntersect')],
                          ['subtract', t('ribbonMergeSubtract')],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          onClick={() => {
                            setMergeOpen(false)
                            onMergeShapes(mode)
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('ribbonGroupShapeStyle')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${shapeStyleOpen ? 'active' : ''}`}
                  disabled={!onShapeStyle}
                  data-tip={t('ribbonShapeStyleTip')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'shapeStyle')
                  }}
                  onClick={() => setShapeStyleOpen((v) => !v)}
                >
                  <span className="rb-big-icon">
                    <IconShapeStyle size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('ribbonGroupShapeStyle')}</span>
                </button>
                {shapeStyleOpen && (
                  <div
                    className="rb-drop rb-menu ctx-style-grid"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {shapeStyles(themeGrid).map((s, si) => (
                      <button
                        key={si}
                        className="ctx-style-cell"
                        style={{
                          background: s.fill.hex,
                          borderColor: s.stroke.hex,
                          borderStyle: s.dash ? 'dashed' : 'solid',
                        }}
                        aria-label={`${s.fill.hex} / ${s.stroke.hex}${s.dash ? ` (${s.dash})` : ''}`}
                        onClick={() => {
                          setShapeStyleOpen(false)
                          onShapeStyle?.(s)
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('paneFormatFill')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${shapeFillOpen ? 'active' : ''}`}
                  disabled={!onShapeFill}
                  data-tip={t('paneFormatFill')}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'shapeFill')
                  }}
                  onClick={() => setShapeFillOpen((v) => !v)}
                >
                  <span className="rb-big-icon">
                    <IconFillColor size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('paneFormatFill')}</span>
                </button>
                {shapeFillOpen && (
                  <ShapeFillMenu
                    currentFill={contextShapeFill ?? null}
                    onPickFill={(fill) => onShapeFill?.(fill)}
                    onPickImage={onShapeFillImage}
                    onMoreGradient={() => {
                      if (!formatOpen) onToggleFormat()
                    }}
                    onClose={() => setShapeFillOpen(false)}
                  />
                )}
              </div>
            </Group>
            <div className="ribbon-sep" />
            <Group label={t('paneFormatOutline')}>
              <div className="rb-drop-wrap">
                <button
                  className={`rb-big ${pictureBorderOpen ? 'active' : ''}`}
                  disabled={!onPictureStroke}
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    closeSiblingPanels(e, closePanels, 'pictureBorder')
                  }}
                  onClick={() => {
                    pictureBorderDraft.current = null
                    setPictureBorderOpen((v) => !v)
                  }}
                  data-tip={t('paneFormatOutline')}
                >
                  <span className="rb-big-icon">
                    <IconPageBorders size={BIG} />
                    <RbCaret />
                  </span>
                  <span>{t('paneFormatOutline')}</span>
                </button>
                {pictureBorderOpen && (
                  <div
                    className="rb-drop rb-menu rb-outline-menu"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <ColorPicker
                      value={toPickerHex(contextPictureStroke?.color)}
                      strings={{
                        themeColors: t('ribbonThemeColorsSection'),
                        standardColors: t('ribbonStandardColors'),
                        moreColors: t('ribbonMoreColors'),
                        eyedropper: t('ribbonEyedropper'),
                      }}
                      moreInputProps={{
                        onPointerDown: (e) => armColorInput(e.currentTarget),
                        onChange: (e) => commitPictureBorder({ color: e.currentTarget.value }),
                      }}
                      onPick={(hex, theme) => {
                        setPictureBorderOpen(false)
                        dropPictureBorder()
                        if (hex)
                          commitPictureBorder(theme ? { colorScheme: theme } : { color: hex }, true)
                      }}
                    />
                    {[0.5, 1, 1.5, 2.25, 3, 4.5, 6].map((pt) => (
                      <button
                        key={pt}
                        className={contextPictureStroke?.widthPt === pt ? 'active' : ''}
                        onClick={() => {
                          setPictureBorderOpen(false)
                          commitPictureBorder({ widthPt: pt }, true)
                        }}
                      >
                        {pt} pt
                      </button>
                    ))}
                    <div className="rb-menu-sep" />
                    {(
                      [
                        ['solid', t('ribbonLineSolid')],
                        ['dash', t('ribbonLineDash')],
                        ['sysDot', t('ribbonLineDot')],
                        ['dashDot', t('ribbonLineDashDot')],
                      ] as const
                    ).map(([dash, label]) => (
                      <button
                        key={dash}
                        className={
                          contextPictureStroke &&
                          (dash === 'solid'
                            ? !contextPictureStroke.dashPreset
                            : contextPictureStroke.dashPreset === dash)
                            ? 'active'
                            : ''
                        }
                        onClick={() => {
                          setPictureBorderOpen(false)
                          commitPictureBorder({ dash }, true)
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    {contextLineEnds && (
                      <>
                        <div className="rb-menu-group-label">{t('paneArrows')}</div>
                        <ArrowStyles
                          ends={contextLineEnds}
                          onPick={(ends) => {
                            setPictureBorderOpen(false)
                            commitPictureBorder(ends, true)
                          }}
                        />
                      </>
                    )}
                    <div className="rb-menu-sep" />
                    <button
                      className={!contextPictureStroke ? 'active' : ''}
                      onClick={() => {
                        setPictureBorderOpen(false)
                        // A pending debounced color commit still holds the prior draft
                        // in its closure and would re-apply the border after the clear
                        if (pictureBorderTimer.current) {
                          window.clearTimeout(pictureBorderTimer.current)
                          pictureBorderTimer.current = null
                        }
                        pictureBorderDraft.current = null
                        onPictureStroke?.(null)
                      }}
                    >
                      {t('paneFormatNoOutline')}
                    </button>
                  </div>
                )}
              </div>
              <DropButton
                rb={tabCtx}
                dropKey="shapeEffects"
                label={t('ribbonShapeEffects')}
                icon={<PictureIcon name="effects" size={BIG} />}
                disabled={!pictures.hasEffectTargets}
              >
                <EffectsMenu
                  sections={shapeEffectSections(pictures.accents)}
                  onPick={(effects) => {
                    setInsertDrop(null)
                    pictures.setEffects(effects)
                  }}
                  onOptions={() => {
                    setInsertDrop(null)
                    if (!formatOpen) onToggleFormat()
                  }}
                />
              </DropButton>
            </Group>
            <div className="ribbon-sep" />
            <RibbonWordArtGroup
              rb={tabCtx}
              tools={textEffects}
              onFill={(hex, theme) => (editing ? onTextColor : onElementTextColor)(hex, theme)}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}
