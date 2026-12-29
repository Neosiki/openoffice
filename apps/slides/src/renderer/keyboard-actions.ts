/**
 * Global keyboard shortcuts extracted from App.tsx: ⌘Z undo, ⌘F
 * find, zoom, element clipboard, format painter, selection cycling, nudging…
 * The handler reads the latest App state through ActionCtx, so App attaches it
 * once with an empty dependency list.
 */
import { deleteSelectedVertex } from './edit-points-actions'
import type { FontSizeStep } from '@genoffice/pptx-ops/font-size'
import { shortcutLetterOf } from '@genoffice/ui'
import type { ActionCtx, EditingCellState, EditingState } from './action-context'
import { focusedElement, pageTextSelected, standbyEditor } from './active-edit'
import { nudge, nudgeOf } from './nudge'
import { isEditableText } from './konva-adapter'
import * as clipboardActions from './clipboard-actions'
import * as arrangeActions from './arrange-actions'
import * as slideActions from './slide-actions'
import * as showActions from './show-actions'
import * as styleActions from './style-actions'
import { flushActiveEdit } from './file-actions'
import { canSmartArtAction, diagramOf, smartArtNodeAction } from './smartart-design'
import { shouldRouteHistoryToDeck } from './undo-routing'
import { rangeSelection } from '../shared/slide-selection'
import { nextPreset, prevPreset } from './zoom-steps'
import { repeatLast } from './repeat-action'
import * as tableActions from './table-actions'
import {
  adjacentTableCell,
  makeTableCellSelection,
  selectAllTableCells,
  type CellNavDir,
  type CellCoord,
} from './table-selection'
import { cellBeside, targetIn, wholeLines } from './table-target'

/** Whether focus is in a text input (input/textarea/contentEditable) — these cases use native undo/delete */
export function inTextField(): boolean {
  const el = focusedElement()
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

/** The text edit overlay (shape text or table cell) is the one contentEditable the format shortcuts act in */
function inEditorOverlay(): boolean {
  return !!focusedElement()?.closest('.slide-text-editor')
}

/** Whether the keys are for the slide: no field and no control has the focus */
const onSlide = (): boolean => focusedElement() === document.body

const inOrder = (a: CellCoord, b: CellCoord) => a.row - b.row || a.col - b.col

export type TypeTarget = { shape: EditingState } | { cell: EditingCellState }

/**
 * Where what is typed goes, measured on PowerPoint for Windows: after the text of the one shape
 * selected, or of the first cell of a table; with cells selected, in place of the text of the first
 * of them, whichever way they were selected.
 */
export function typeTarget({
  slide,
  selectedIds,
  tableSelection,
  findNodeCtx,
}: Pick<ActionCtx, 'slide' | 'selectedIds' | 'tableSelection' | 'findNodeCtx'>): TypeTarget | null {
  const first = (cells: CellCoord[]) => {
    const { row, col } = [...cells].sort(inOrder)[0]!
    return { row, col }
  }
  const picked = tableSelection?.cells.length ? tableSelection : null
  if (picked && slide?.nodes.some((n) => n.sourceId === picked.sourceId && n.type === 'table')) {
    return { cell: { sourceId: picked.sourceId, ...first(picked.cells), selectAll: true } }
  }
  const at = selectedIds.length === 1 ? findNodeCtx(selectedIds[0]!) : null
  if (!at) return null
  const { node, groupId } = at
  const { sourceId } = node
  if (isEditableText(node)) return { shape: { sourceId, ...(groupId ? { groupId } : {}) } }
  if (node.type !== 'table' || groupId || !node.cells.length) return null
  return { cell: { sourceId, ...first(node.cells) } }
}

/** Opens the editor there. */
export function startTyping(
  ctx: Pick<ActionCtx, 'setEditing' | 'setEditingCell' | 'setTableSelection'>,
  target: TypeTarget,
  entry: { selectAll?: boolean; clear?: boolean } = {},
): void {
  if ('shape' in target) return ctx.setEditing({ ...target.shape, ...entry })
  ctx.setTableSelection?.(null)
  ctx.setEditingCell({ session: tableActions.nextCellSession(), ...target.cell, ...entry })
}

const ALIGN_KEYS: Record<string, 'left' | 'center' | 'right' | 'justify'> = {
  l: 'left',
  e: 'center',
  r: 'right',
  j: 'justify',
}

const TOGGLE_KEYS: Record<string, 'bold' | 'italic' | 'underline'> = {
  b: 'bold',
  i: 'italic',
  u: 'underline',
}

/** ⌘]/⌘[ = ±1 pt; ⇧⌘> / ⇧⌘< = next/previous ladder rung (key is layout-resolved, so '.'/',' cover keyboards where Shift yields no '>'/'<') */
function fontSizeStepFor(e: KeyboardEvent): FontSizeStep | null {
  if (!e.shiftKey) {
    if (e.key === ']') return { dir: 1, mode: 'point' }
    if (e.key === '[') return { dir: -1, mode: 'point' }
    return null
  }
  if (e.key === '>' || e.key === '.') return { dir: 1, mode: 'ladder' }
  if (e.key === '<' || e.key === ',') return { dir: -1, mode: 'ladder' }
  return null
}

/** PowerPoint deletes/cuts/copies whole slides only while the thumbnail pane, outline pane or sorter has keyboard focus */
export function slideRailHasFocus(): boolean {
  return !!document.activeElement?.closest('.slide-list, .outline-pane, .sorter-view')
}

/** Whether the key opens the text of what is selected, all of it selected (PowerPoint) */
function opensText(e: KeyboardEvent, ctx: ActionCtx): boolean {
  if (e.key !== 'Enter' && e.key !== 'F2') return false
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return false
  return !ctx.masterItems && ctx.viewMode !== 'reading'
}

// Delete/Backspace delete selection, arrow keys nudge selection
export function handleGlobalKeydown(
  ctx: ActionCtx,
  e: KeyboardEvent,
  platform = navigator.platform,
): void {
  if (ctx.slideShow || ctx.presenter) return // In show/presenter view: navigation keys are handled by those views
  const mod = e.metaKey || e.ctrlKey
  const letter = shortcutLetterOf(e)
  const inField = inTextField()
  const { editing, selectedIds, slide } = ctx
  // F5 show from start / ⇧F5 from current slide
  if (e.key === 'F5' && !mod) {
    e.preventDefault()
    showActions.startSlideShow(ctx, !e.shiftKey)
    return
  }
  // PowerPoint for macOS: ⌘+Enter starts from the current slide. Keep
  // Ctrl+Enter untouched on Windows, where PowerPoint uses it to move between
  // placeholders (and Shift+F5 already starts from the current slide).
  if (
    /mac/i.test(platform) &&
    e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.shiftKey &&
    e.key === 'Enter'
  ) {
    if (e.defaultPrevented || editing || inField || ctx.cropTarget) return
    e.preventDefault()
    showActions.startSlideShow(ctx, false)
    return
  }
  // PowerPoint's new-slide chord: Ctrl+M on Windows, ⇧⌘N on mac. The renderer sees ⌘M
  // before the menu accelerator (measured), so it must stay untouched there for Minimize.
  // Commits an open text edit and the notes draft first, in save()'s order.
  const mac = /mac/i.test(platform)
  if (
    mod &&
    !e.altKey &&
    ((!mac && !e.shiftKey && letter === 'm') || (mac && e.metaKey && e.shiftKey && letter === 'n'))
  ) {
    if (e.defaultPrevented || ctx.viewMode === 'reading' || ctx.masterItems || ctx.cropTarget)
      return
    e.preventDefault()
    void flushActiveEdit(ctx)
      .then(() => ctx.flushNotes())
      .then(() => slideActions.addSlide(ctx))
    return
  }
  // Undo/redo (menu accelerators normally intercept; fallback for shell/menuless scenarios)
  if (mod && !e.altKey && (letter === 'z' || letter === 'y')) {
    // the text being edited has taken its own steps by now
    if (e.defaultPrevented) return
    const elsewhere = editing || (inField && !shouldRouteHistoryToDeck(e.target as HTMLElement))
    if (elsewhere && !inEditorOverlay()) return
    e.preventDefault()
    void (letter === 'y' || e.shiftKey ? ctx.redo() : ctx.undo())
    return
  }
  // F4 repeats the last repeatable action (PowerPoint); inside the text editor it hits
  // the current selection, in other fields the key is left alone
  if (e.key === 'F4' && !mod && !e.altKey && !e.shiftKey) {
    if (e.defaultPrevented || (inField && !inEditorOverlay())) return
    if (ctx.viewMode === 'reading' || ctx.masterItems || ctx.cropTarget) return
    if (repeatLast(ctx)) e.preventDefault()
    return
  }
  // Alt+F10 shows/hides the selection pane (PowerPoint)
  if (e.key === 'F10' && e.altKey && !mod && !e.shiftKey) {
    if (ctx.viewMode === 'reading' || ctx.masterItems) return
    e.preventDefault()
    ctx.toggleSelectionPane()
    return
  }
  // ⌘F find/replace
  if (mod && !e.altKey && letter === 'f') {
    if (editing || ctx.editingCell) return
    e.preventDefault()
    ctx.setFindOpen(true)
    return
  }
  // ⌘K: annotate the selection with an AI edit
  if (mod && !e.altKey && !e.shiftKey && letter === 'k') {
    if (editing || ctx.editingCell || inField || selectedIds.length === 0) return
    e.preventDefault()
    ctx.openAskPopover()
    return
  }
  // ⌘P print
  if (mod && !e.altKey && !e.shiftKey && letter === 'p') {
    if (editing || ctx.editingCell || inField) return
    e.preventDefault()
    ctx.setPrintDlgOpen(true)
    return
  }
  // Paste Special: Ctrl+Alt+V, ⌃⌘V on a Mac
  if (
    letter === 'v' &&
    !e.shiftKey &&
    (mac ? e.metaKey && e.ctrlKey && !e.altKey : e.ctrlKey && e.altKey) &&
    (!inField || inEditorOverlay()) &&
    !ctx.masterItems &&
    ctx.viewMode !== 'reading' &&
    !ctx.cropTarget
  ) {
    e.preventDefault()
    ctx.textDialogs.openPasteSpecial()
    return
  }
  // PowerPoint text formatting: ⌘L/E/R/J align, ⌘T font dialog, ⌘]/⌘[ ±1 pt, ⇧⌘>/⇧⌘<
  // grow/shrink font, ⌘B/I/U. Inside the edit overlay they hit the selection (B/I/U stay
  // native there); with shapes selected they change the whole shapes; any other
  // field keeps its native keys.
  if (
    mod &&
    !e.altKey &&
    !e.defaultPrevented &&
    !ctx.masterItems &&
    ctx.viewMode !== 'reading' &&
    !ctx.cropTarget
  ) {
    const inEditor = !!(editing || ctx.editingCell) && inEditorOverlay()
    if (inEditor || (!inField && selectedIds.length > 0)) {
      const align = !e.shiftKey && letter ? ALIGN_KEYS[letter] : undefined
      if (align) {
        e.preventDefault()
        styleActions.onAlign(ctx, align)
        return
      }
      if (!e.shiftKey && letter === 't') {
        e.preventDefault()
        ctx.textDialogs.openFont()
        return
      }
      const step = fontSizeStepFor(e)
      if (step) {
        e.preventDefault()
        styleActions.onFontSizeStep(ctx, step)
        return
      }
      const toggle = !e.shiftKey && letter ? TOGGLE_KEYS[letter] : undefined
      if (toggle && !inEditor) {
        e.preventDefault()
        styleActions.onTextToggle(ctx, toggle)
        return
      }
    }
  }
  // Zoom shortcut fallback
  if (mod && !inField && (e.key === '=' || e.key === '+')) {
    e.preventDefault()
    ctx.setZoom(nextPreset)
    return
  }
  if (mod && !inField && e.key === '-') {
    e.preventDefault()
    ctx.setZoom(prevPreset)
    return
  }
  if (mod && !inField && e.key === '0') {
    e.preventDefault()
    ctx.setZoom(1)
    return
  }
  if (editing || inField) return
  // ⌘C/⌘X with text dragged in plain DOM (e.g. AI panel, focus on body): let the
  // native copy run instead of hijacking it for the slide/element clipboard
  if (mod && !e.altKey && !e.shiftKey && (letter === 'c' || letter === 'x')) {
    if (pageTextSelected()) return
  }
  // An open overlay (menu, dialog, popover, crop, media, draw mode) owns Escape outright, and so does
  // a field of the ribbon, which gives up the focus on it
  if (e.key === 'Escape' && (ctx.overlayOpen || e.defaultPrevented)) return
  // Esc: drop the ink pen/highlighter/eraser back to the select tool (PowerPoint behavior)
  if (e.key === 'Escape' && ctx.inkTool !== 'select') {
    e.preventDefault()
    ctx.setInkTool('select')
    return
  }
  // Esc: exit format painter continuous mode
  if (e.key === 'Escape' && ctx.brushMode) {
    e.preventDefault()
    ctx.setBrushMode(null)
    ctx.setStatus('')
    return
  }
  // Esc: disarm the animation painter
  if (e.key === 'Escape' && ctx.animPainter) {
    e.preventDefault()
    ctx.setAnimPainter(null)
    ctx.setStatus('')
    return
  }
  if (e.key === 'Escape' && ctx.editPointsTarget) {
    e.preventDefault()
    ctx.setEditPointsTarget(null)
    return
  }
  // Edit Points: Delete removes the selected vertex, not the shape
  if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.editPointsTarget?.vertex != null) {
    e.preventDefault()
    deleteSelectedVertex(ctx)
    return
  }
  // Element clipboard (text editing uses the native clipboard, not intercepted)
  if (mod && !e.altKey && letter === 'v') {
    if (e.shiftKey) {
      // ⌘⇧V: paste format
      e.preventDefault()
      void clipboardActions.pasteFormat(ctx)
      return
    }
    e.preventDefault()
    void clipboardActions.pasteClipboard(ctx)
    return
  }
  // Esc steps out of a pick inside a chart: the point, then its series, then the chart
  if (e.key === 'Escape' && ctx.chartPick) {
    e.preventDefault()
    const { sourceId, row, pt } = ctx.chartPick
    ctx.setChartPick(pt == null ? null : { sourceId, row })
    return
  }
  // Esc leaves the item picked inside a diagram and keeps the diagram selected
  if (e.key === 'Escape' && ctx.smartArtPick) {
    e.preventDefault()
    ctx.setSmartArtPick(null)
    return
  }
  // Enter and F2 on a diagram edit the text of the item picked, or of the first one
  if ((e.key === 'Enter' || e.key === 'F2') && !mod && !e.altKey && !e.shiftKey && onSlide()) {
    const diagram = diagramOf(ctx.selectedNode)
    if (diagram) {
      e.preventDefault()
      ctx.openSmartArtText(diagram.sourceId, ctx.smartArtPick?.path ?? [0])
      return
    }
  }
  // Esc and F2 exit multi-cell table selection back to whole-table selection (PowerPoint)
  if ((e.key === 'Escape' || (e.key === 'F2' && !mod && !e.altKey)) && ctx.tableSelection) {
    e.preventDefault()
    ctx.setTableSelection?.(null)
    return
  }
  // Esc exits in-group editing, back to whole-group selection
  if (e.key === 'Escape' && ctx.enteredGroupId) {
    e.preventDefault()
    ctx.setSelectedIds([ctx.enteredGroupId])
    ctx.setEnteredGroupId(null)
    return
  }
  // Esc deselects (PowerPoint)
  if (e.key === 'Escape' && selectedIds.length > 0) {
    e.preventDefault()
    ctx.setSelectedIds([])
    return
  }
  // Multi-cell table selection shortcuts (PowerPoint): arrow/Shift+arrow navigation, Tab, Ctrl+A,
  // Delete clears cell text and Backspace whole rows too, typing/Enter edits the anchor cell.
  if (ctx.tableSelection && ctx.tableSelection.cells.length > 0 && slide) {
    const tsel = ctx.tableSelection
    const tbl = slide.nodes.find((n) => n.sourceId === tsel.sourceId)
    if (tbl?.type === 'table') {
      if (mod && !e.altKey && letter === 'a') {
        e.preventDefault()
        const all = selectAllTableCells(tbl)
        if (all) ctx.setTableSelection?.(all)
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        // whole rows or columns: Backspace takes them out of the table, Delete only their text
        const lines = e.key === 'Backspace' && wholeLines(targetIn(tbl, tsel.cells))
        if (lines) ctx.table.remove(lines)
        else void tableActions.clearSelectedTableCells(ctx)
        return
      }
      const arrowDir: CellNavDir | null =
        e.key === 'ArrowLeft'
          ? 'left'
          : e.key === 'ArrowRight'
            ? 'right'
            : e.key === 'ArrowUp'
              ? 'up'
              : e.key === 'ArrowDown'
                ? 'down'
                : null
      if (arrowDir && !mod && !e.altKey) {
        e.preventDefault()
        if (e.shiftKey) {
          const next = adjacentTableCell(tbl, tsel.focus, arrowDir)
          if (next) ctx.setTableSelection?.(makeTableCellSelection(tbl, tsel.anchor, next))
        } else {
          ctx.setTableSelection?.(null)
          ctx.setEditingCell({
            sourceId: tbl.sourceId,
            ...cellBeside(targetIn(tbl, tsel.cells), arrowDir),
            selectAll: true,
            session: tableActions.nextCellSession(),
          })
        }
        return
      }
      if (e.key === 'Tab' && !mod && !e.altKey) {
        e.preventDefault()
        const sorted = [...tbl.cells].sort(inOrder)
        const idx = sorted.findIndex((c) => c.row === tsel.focus.row && c.col === tsel.focus.col)
        // out of several cells into the first of them, out of one into the next
        const next =
          tsel.cells.length > 1
            ? [...tsel.cells].sort(inOrder)[0]
            : (sorted[idx + (e.shiftKey ? -1 : 1)] ?? sorted[idx] ?? sorted[0])
        if (next) {
          ctx.setTableSelection?.(null)
          ctx.setEditingCell({
            sourceId: tbl.sourceId,
            row: next.row,
            col: next.col,
            selectAll: true,
            session: tableActions.nextCellSession(),
          })
        }
        return
      }
    }
  }
  // Typing / Enter / F2 directly on a selected text shape, a table or its cells
  const cells = !!ctx.tableSelection?.cells.length
  if (cells || (selectedIds.length === 1 && onSlide())) {
    if (e.key.length === 1 && !mod && !e.altKey) {
      // the letter goes in by itself, as the editor that stands by there has the focus or is given it
      standbyEditor()?.focus({ preventScroll: true })
      return
    }
    const target = opensText(e, ctx) && typeTarget(ctx)
    if (target) {
      e.preventDefault()
      // Enter is typed over the text of a cell too
      startTyping(ctx, target, cells ? { clear: true } : { selectAll: true })
      return
    }
  }
  // Tab / Shift+Tab: cycle shape selection in z-order. Only take over when
  // focus is on the canvas/body, not hijacking focus navigation in ribbon controls etc.
  if (e.key === 'Tab' && !mod && !e.altKey && onSlide()) {
    const ids = (slide?.nodes ?? [])
      .filter((n) => !n.decoration && n.type !== 'placeholder-chip')
      .map((n) => n.sourceId)
    if (ids.length) {
      e.preventDefault()
      const cur = selectedIds.length ? ids.indexOf(selectedIds[selectedIds.length - 1]!) : -1
      const next =
        cur < 0
          ? e.shiftKey
            ? ids.length - 1
            : 0
          : e.shiftKey
            ? (cur - 1 + ids.length) % ids.length
            : (cur + 1) % ids.length
      ctx.setSelectedIds([ids[next]!])
    }
    return
  }
  // ⌘A: every slide with the rail/sorter focused (PowerPoint), otherwise every
  // element on the page (excluding decoration layer/placeholder chips/full-page backgrounds)
  if (mod && !e.altKey && letter === 'a') {
    e.preventDefault()
    if (slideRailHasFocus() && ctx.slides.length > 0) {
      ctx.setSelectedSlides(rangeSelection(0, ctx.slides.length - 1))
      return
    }
    const ids = (slide?.nodes ?? [])
      .filter((n) => !n.decoration && !n.background && n.type !== 'placeholder-chip')
      .map((n) => n.sourceId)
    if (ids.length) ctx.setSelectedIds(ids)
    return
  }
  // Nothing selected: ↑/↓ and PageUp/PageDown switch slides from either the
  // canvas (body focus) or the thumbnail rail (PowerPoint behavior; mac
  // keyboards have no physical PageUp/PageDown). defaultPrevented skips events
  // already consumed by the reading view's capture-phase handler; the focus
  // check keeps ribbon widgets untouched.
  if (selectedIds.length === 0) {
    const railFocus = slideRailHasFocus()
    if (
      !mod &&
      !e.altKey &&
      !e.defaultPrevented &&
      !ctx.masterItems &&
      ctx.slides.length > 0 &&
      (railFocus || onSlide()) &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'PageDown')
    ) {
      e.preventDefault()
      const delta = e.key === 'ArrowUp' || e.key === 'PageUp' ? -1 : 1
      const next = Math.max(0, Math.min(ctx.current + delta, ctx.slides.length - 1))
      ctx.setCurrent(next)
      ctx.setSelectedSlides([next])
      return
    }
    // Slide-level Delete/Backspace/⌘C/⌘X/Home/End only with the rail or sorter focused:
    // deselecting on the canvas and pressing Delete must not drop the slide.
    if (!railFocus) return
    // Home/End jump to the first/last slide; with Shift the range grows from the anchor (PowerPoint)
    if (
      !mod &&
      !e.altKey &&
      !e.defaultPrevented &&
      !ctx.masterItems &&
      ctx.slides.length > 0 &&
      (e.key === 'Home' || e.key === 'End')
    ) {
      e.preventDefault()
      const edge = e.key === 'Home' ? 0 : ctx.slides.length - 1
      if (e.shiftKey) {
        ctx.setSelectedSlides(rangeSelection(ctx.current, edge))
      } else {
        ctx.setCurrent(edge)
        ctx.setSelectedSlides([edge])
      }
      return
    }
    // Delete/Backspace removes the selected slides (same action as the thumbnail
    // context menu; deleteSlides keeps ≥1 slide). Not while inking or in
    // reading view (both clear the selection), and not with plain-DOM text
    // dragged (AI panel): the key targets that text.
    if (
      !mod &&
      !e.altKey &&
      !e.defaultPrevented &&
      !ctx.masterItems &&
      ctx.inkTool === 'select' &&
      ctx.viewMode !== 'reading' &&
      ctx.slides.length > 0 &&
      (window.getSelection()?.isCollapsed ?? true) &&
      (e.key === 'Delete' || e.key === 'Backspace')
    ) {
      e.preventDefault()
      void slideActions.deleteSlides(ctx, ctx.selectedSlides)
      return
    }
    if (mod && !e.altKey && !e.shiftKey && letter === 'c') {
      e.preventDefault()
      void clipboardActions.copySlides(ctx, ctx.selectedSlides)
    } else if (mod && !e.altKey && !e.shiftKey && letter === 'x') {
      e.preventDefault()
      void slideActions.cutSlides(ctx, ctx.selectedSlides)
    }
    return
  }
  if (mod && !e.altKey && letter === 'c') {
    if (e.shiftKey) {
      // ⌘⇧C: copy format
      e.preventDefault()
      clipboardActions.copyFormat(ctx)
      return
    }
    e.preventDefault()
    void clipboardActions.copySelected(ctx)
    return
  }
  if (mod && !e.altKey && letter === 'x') {
    e.preventDefault()
    void clipboardActions.cutSelected(ctx)
    return
  }
  // ⌘D duplicate in place
  if (mod && !e.altKey && letter === 'd') {
    e.preventDefault()
    void clipboardActions.duplicateSelected(ctx, selectedIds)
    return
  }
  // ⌘G group / ⌘⇧G ungroup
  if (mod && !e.altKey && letter === 'g') {
    e.preventDefault()
    if (e.shiftKey) void arrangeActions.ungroupSelected(ctx)
    else void arrangeActions.groupSelected(ctx)
    return
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    // an item picked inside a diagram goes alone; the last one goes with its diagram
    if (canSmartArtAction(diagramOf(ctx.selectedNode), ctx.smartArtPick, 'delete'))
      void smartArtNodeAction(ctx, 'delete')
    else void clipboardActions.deleteSelected(ctx)
    return
  }
  const arrow = e.altKey ? null : nudgeOf(e, mod)
  if (!arrow) return
  e.preventDefault()
  void nudge(ctx, arrow)
}
