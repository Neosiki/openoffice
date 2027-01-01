/**
 * The table tools: what the Table Design and Table Layout tabs show of the table picked, what they do
 * to it, and the dialogs they open. App hands `ribbon` to the ribbon and draws `dialogs`.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { TableBorderPreset } from '@genoffice/pptx-engine'
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { PatternFillSpec, TableStylePatch } from '../shared/ipc'
import type { ThemeColorPick } from '@genoffice/ui'
import type { ActionCtx } from './action-context'
import type { EffectPick } from './effect-presets'
import { CellMarginsDialog, SplitCellsDialog } from './components/TableDialogs'
import {
  canMerge,
  deleteLines,
  deleteTable,
  distributeLines,
  drawInTable,
  formatCells,
  insertLines,
  mergeCells,
  selectLines,
  setCellMargins,
  setLineSize,
  setTableEffects,
  setTableSize,
  setTableStyle,
  sizesOf,
  splitCells,
  type CellMargins,
} from './table-commands'
import type { Point, TableTool } from './table-draw'
import { useEscOverlay } from './esc-overlay'
import { flushActiveEdit } from './active-edit'
import { t } from './i18n/locale'
import { cellMarginsOf, marginPresetOf, type MarginPreset } from './table-margins'
import { cellsOf, tableTarget, type Axis, type TableTarget } from './table-target'

/** What the border commands draw with. No color of its own: the text color of the theme. */
export interface TablePen {
  color: string | null
  /** the color of the theme it is, which the lines then follow */
  theme?: ThemeColorPick | undefined
  widthPt: number
  /** a:prstDash val; 'none' = no line */
  dash: string
}

/** What the two tabs need of all this */
export interface TableRibbon {
  /** the table and the cells picked; null without one */
  target: TableTarget | null
  slideIndex: number
  sizes: ReturnType<typeof sizesOf> | null
  /** the preset every cell picked has its margins by */
  margins: MarginPreset | null
  canMerge: boolean
  gridlines: boolean
  toggleGridlines: () => void
  lockRatio: boolean
  setLockRatio: (on: boolean) => void
  pen: TablePen
  setPen: (patch: Partial<TablePen>) => void
  /** what the two split buttons do again: the last color, the last command */
  shade: string
  shadeTheme: ThemeColorPick | undefined
  borders: TableBorderPreset
  setStyle: (patch: TableStylePatch) => void
  shadeCells: (color: string, theme?: ThemeColorPick) => void
  /** the pattern of the first cell picked */
  pattern: Extract<TableRenderNode['cells'][number]['fill'], { kind: 'pattern' }> | null
  patternCells: (pick: PatternFillSpec) => void
  /** a bevel for the cells picked, or a shadow or a reflection for the table */
  addEffect: (pick: EffectPick) => void
  drawBorders: (preset: TableBorderPreset) => void
  /** the pen or the eraser in hand; picked again it is put down */
  tool: TableTool | null
  pickTool: (tool: TableTool) => void
  select: (what: Axis | 'table') => void
  insert: (side: 'above' | 'below' | 'left' | 'right') => void
  remove: (what: Axis | 'table') => void
  merge: () => void
  openSplit: () => void
  /** `goOn`: the caret goes back into the cell typed in */
  setSize: (axis: Axis, emu: number, goOn: boolean) => void
  distribute: (axis: Axis) => void
  setTableSize: (side: 'w' | 'h', emu: number) => void
  setMargins: (margins: Partial<CellMargins> | null) => void
  openMargins: () => void
}

const GRIDLINES_KEY = 'ai-slides-table-gridlines'
const FIRST_SHADE = '#D6E4F0'

type Dialog =
  { kind: 'split' } | { kind: 'margins'; initial: Record<keyof CellMargins, number | null> }

export function useTableTools({
  ctxRef,
  view,
}: {
  ctxRef: { current: ActionCtx }
  /** what of the context the tabs are read from, as this render has it */
  view: Pick<ActionCtx, 'slide' | 'current' | 'selectedIds' | 'tableSelection' | 'editingCell'>
}): {
  ribbon: TableRibbon
  dialogs: ReactNode
  /** What the canvas needs while the pen or the eraser is in hand */
  draw: {
    tool: TableTool
    pen: { color: string; width: number }
    onDraw: (from: Point, to: Point) => void
  } | null
  putDown: () => void
} {
  const { slide, current, selectedIds, tableSelection, editingCell } = view
  const [pen, setPen] = useState<TablePen>({ color: null, widthPt: 1, dash: 'solid' })
  const [shade, setShade] = useState<{ color: string; theme?: ThemeColorPick | undefined }>({
    color: FIRST_SHADE,
  })
  const [borders, setBorders] = useState<TableBorderPreset>('all')
  const [lockRatio, setLockRatio] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [tool, setTool] = useState<TableTool | null>(null)
  // one after the other: each finds the table as the one before has left it
  const drawing = useRef<Promise<void>>(Promise.resolve())
  // on unless it was turned off, as in PowerPoint
  const [gridlines, setGridlines] = useState(() => localStorage.getItem(GRIDLINES_KEY) !== '0')
  const getCtx = () => ctxRef.current

  const read = useMemo(() => {
    const target = tableTarget({ slide, selectedIds, tableSelection, editingCell })
    if (!target || !slide) return { target: null, sizes: null, margins: null, canMerge: false }
    const picked = cellsOf(target)
    const cells = target.table.cells.filter((c) =>
      picked.some((at) => at.row === c.row && at.col === c.col),
    )
    return {
      target,
      sizes: sizesOf(target, slide.scale),
      margins: marginPresetOf(cells, slide.scale),
      canMerge: canMerge(target),
      cells,
    }
  }, [slide, selectedIds, tableSelection, editingCell])
  const putDown = () => {
    if (!tool) return
    setTool(null)
    getCtx().setStatus('')
  }
  useEscOverlay(tool !== null, putDown)
  const penPatch = {
    borderWidthPt: pen.widthPt,
    borderDash: pen.dash,
    ...(pen.theme ? { borderScheme: pen.theme } : pen.color ? { borderColor: pen.color } : {}),
  }
  const none = !read.target
  useEffect(() => {
    if (none) setLockRatio(false)
  }, [none])

  const ribbon: TableRibbon = {
    target: read.target,
    slideIndex: current,
    sizes: read.sizes,
    margins: read.margins,
    canMerge: read.canMerge,
    gridlines,
    toggleGridlines: () => {
      localStorage.setItem(GRIDLINES_KEY, gridlines ? '0' : '1')
      setGridlines(!gridlines)
    },
    lockRatio,
    setLockRatio,
    pen,
    setPen: (patch) => setPen((was) => ({ ...was, ...patch })),
    shade: shade.color,
    shadeTheme: shade.theme,
    borders,
    setStyle: (patch) => void setTableStyle(getCtx, patch),
    shadeCells: (color, theme) => {
      if (color !== 'none') setShade({ color, theme })
      void formatCells(getCtx, theme ? { shadingScheme: theme } : { shadingColor: color })
    },
    pattern: read.cells?.[0]?.fill.kind === 'pattern' ? read.cells[0].fill : null,
    patternCells: (pick) => void formatCells(getCtx, { shadingPattern: pick }),
    addEffect: ({ cellBevel, shadow, reflection }) =>
      void (cellBevel
        ? formatCells(getCtx, { cellBevel })
        : setTableEffects(getCtx, { shadow, reflection })),
    drawBorders: (preset) => {
      setBorders(preset)
      void formatCells(getCtx, {
        borderPreset: preset,
        ...penPatch,
        borderToggle: true,
      })
    },
    tool,
    pickTool: (next) => {
      if (next === tool) return putDown()
      setTool(next)
      void (async () => {
        await flushActiveEdit(getCtx())
        const ctx = getCtx()
        ctx.setEditing(null)
        ctx.setEditingCell(null)
        ctx.setTableSelection(null)
        ctx.setStatus(t(next === 'pen' ? 'ribbonTableDrawTip' : 'ribbonTableEraserTip'))
      })()
    },
    select: (what) => void selectLines(getCtx, what),
    insert: (side) => void insertLines(getCtx, side),
    remove: (what) => void (what === 'table' ? deleteTable(getCtx) : deleteLines(getCtx, what)),
    merge: () => void mergeCells(getCtx),
    openSplit: () => setDialog({ kind: 'split' }),
    setSize: (axis, emu, goOn) => void setLineSize(getCtx, axis, emu, goOn),
    distribute: (axis) => void distributeLines(getCtx, axis),
    setTableSize: (side, emu) => void setTableSize(getCtx, side, emu, lockRatio),
    setMargins: (margins) => void setCellMargins(getCtx, margins),
    openMargins: () =>
      setDialog({
        kind: 'margins',
        initial: cellMarginsOf(read.cells ?? [], slide?.scale ?? 1),
      }),
  }

  const close = () => setDialog(null)
  const dialogs =
    dialog?.kind === 'split' ? (
      <SplitCellsDialog
        onClose={close}
        onApply={(cols, rows) => {
          close()
          void splitCells(getCtx, cols, rows)
        }}
      />
    ) : dialog?.kind === 'margins' ? (
      <CellMarginsDialog
        initial={dialog.initial}
        onClose={close}
        onApply={(margins) => {
          close()
          void setCellMargins(getCtx, margins)
        }}
      />
    ) : null

  const draw = tool && {
    tool,
    pen: {
      color: pen.color ?? '#000000',
      width: ((pen.widthPt * 96) / 72) * (slide?.scale ?? 1),
    },
    onDraw: (from: Point, to: Point) => {
      drawing.current = drawing.current
        .then(() => drawInTable(getCtx, tool, from, to, penPatch))
        .catch(() => getCtx().setStatus(t('appStatusTableFailed')))
    },
  }
  return { ribbon, dialogs, draw, putDown }
}
