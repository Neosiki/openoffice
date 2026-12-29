/**
 * 3.2 DOM overlay text editing (run-level rich text) — a contentEditable stacked over the text
 * box takes over input (caret/selection/IME for free). Bold/italic/underline are triggered by the
 * ribbon font group (execCommand on the selection). On exit, walk the DOM to extract the
 * paragraph/run structure (each run's format preserved independently) and go through IPC editText.
 */
import { bulletHangPx, typedListMarker } from './auto-list'
import { editorScale, listKind, shiftIndentLevel, tabTypesCharacter } from './indent-level'
import React, { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { EditCaret } from './action-context'
import { focusedElement } from './active-edit'
import {
  formatAutoNum,
  DEFAULT_INSETS_EMU,
  emuToPx,
  SCRIPT_SIZE_RATIO,
  shrunkPt,
  SMALL_CAP_SCALE,
  sourcePieces,
} from '@genoffice/pptx-render'
import type { GlyphRun, ShapeRenderNode, TextLine } from '@genoffice/pptx-render'
import { shortcutLetterOf, type ThemeColorPick } from '@genoffice/ui'
import type { EditParagraph, EditRun, LinkTargetOp } from '../shared/ipc'
import { decodeLinkTarget, encodeLinkTarget } from '../shared/run-link'
import { displayFontFamily, letterFit } from './konva-adapter'
import { isEastAsian, sizeStatusOf, type FontStatus } from './picked-text'
import { facesOf } from './system-fonts'
import { pinPieces, unpinFar, type EditorFlow, type EditorPiece } from './edit-pin'
import { ZOOM_PREVIEW_EVENT } from './zoom-preview'
import {
  applyFontSizeStep,
  DEFAULT_FONT_SIZE_PT,
  type FontSizeStep,
} from '@genoffice/pptx-ops/font-size'
import { bulletRunText } from './bullet-presets'
import { autocorrectEdit, autocorrectPrefs, replaceEntries } from './autocorrect'
import { caretMoved, giveFormat, leaveMark, settleMark } from './caret-format'
import { EditHistory } from './edit-history'
import { LiveFit } from './live-fit'
import { pasteIntoText } from './paste-into-text'
import { readPastedHtml, type PastedHtml } from './paste-html'
import { breakLine, holdLastLine, keepLineLook, refitLines, respace } from './edit-lines'
import { endOf, MARK, placeOf, selectPoints } from './editor-points'
import { isCaretAtEditorEdge, parseTsvGrid, type CellNavDir } from './table-selection'

interface Props {
  node: ShapeRenderNode
  /** Viewport scale (RenderSlide.scale) — editing renders in viewport px; divided back out when committing to pt */
  scale: number
  /** The shape is only selected: the editor is there, unseen, for typing to begin in (use-standby-editor.ts) */
  standby?: boolean
  /** It does: the host is to edit the text, in this same editor */
  onStart?: () => void
  onCommit: (paragraphs: EditParagraph[]) => void
  onCancel: () => void
  /** Tab/Shift+Tab (for table cell editing): commit current content and jump to the next/previous cell.
   * paragraphs=null means content unchanged (the host may skip committing and only jump). */
  onTabNav?: (paragraphs: EditParagraph[] | null, dir: 1 | -1) => void
  /** Ctrl+Enter (PowerPoint for Windows): commit and move to the next placeholder; the host
   * only passes it on non-mac platforms, where Ctrl+Enter falls back to a plain commit. */
  onNextPlaceholder?: (paragraphs: EditParagraph[] | null) => void
  /** Viewport coordinates of the double-click: select the word there when entering editing; defaults to caret at end */
  caretPoint?: EditCaret
  /** Open with the whole text selected (Enter, F2, WordArt placeholder) */
  selectAll?: boolean
  /** Open with the text gone */
  clear?: boolean
  /** ⌘/Ctrl+click on a linked run follows the link (slide jump / external url) */
  onFollowLink?: (target: LinkTargetOp) => void
  /** Edit-frame color (matches the canvas selection chrome: white on dark slide backgrounds) */
  frameColor?: string
  /** Canvas CSS zoom: the outline divides by it to keep a constant on-screen weight */
  zoom?: number
  /** Right-click inside the text: open the text context menu (the edit session stays alive) */
  onContextMenu?: (x: number, y: number, collapsed: boolean) => void
  /** Left press on the frame around the text (not on a line box) commits the edit and hands the press over as a shape drag */
  onFrameDrag?: (ev: MouseEvent) => void
  /** Editing a table cell (disables fresh-autoshape centering and keeps width pinned to the cell box) */
  isTableCell?: boolean
  /** Arrow key at cell text edge: commit current cell (if changed) and jump to the adjacent cell. Returns true if navigation happened. */
  onArrowNav?: (paragraphs: EditParagraph[] | null, dir: CellNavDir) => boolean
  /** Shift+arrow past cell edge: commit current cell and switch to multi-cell selection. Returns true if selection switched. */
  onExtendCellSelection?: (paragraphs: EditParagraph[] | null, dir: CellNavDir) => boolean
  /** Second Ctrl/Cmd+A inside cell editor: commit and select all cells of the table */
  onSelectAllCells?: (paragraphs: EditParagraph[] | null) => void
  /** Dragging pointer into another cell of the same table: return true to commit and hand off to multi-cell drag selection. */
  onDragExitCell?: (paragraphs: EditParagraph[] | null, ev: MouseEvent) => boolean
  /** Pasting tabular (TSV) text into a table cell: spread across neighboring cells */
  onPasteTableGrid?: (paragraphs: EditParagraph[] | null, grid: string[][]) => void
  /** What is pasted is no text (a table, a picture, objects of a slide): it is for the slide */
  onPasteObjects?: () => void
  /** Double-click on an equation: the host offers to change it (paragraph and run as the model has them) */
  onEditEquation?: (para: number, run: number) => void
}

/**
 * PowerPoint/WPS keep the click split while editing: a press on a laid-out line places the caret,
 * a press on the frame around the text grabs the shape. Line boxes come from the live DOM (the
 * layout under edit may already differ from the canvas), expanded by a small screen-px pad.
 * An empty body counts as text over the whole frame; an empty paragraph row is a caret line.
 */
export function pressOnEditFrame(
  editor: HTMLElement,
  target: EventTarget | null,
  x: number,
  y: number,
  padPx = 4,
): boolean {
  if (!editor.textContent?.trim()) return false
  if (!(target instanceof Node) || target === editor || !editor.contains(target)) return true
  let para: Node = target
  while (para.parentNode && para.parentNode !== editor) para = para.parentNode
  // An empty paragraph only has a <br> (zero-width rect): the whole row stays a caret line
  if (!para.textContent?.trim()) return false
  const range = document.createRange()
  range.selectNodeContents(para)
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0)
  if (!rects.length) return false
  return !rects.some(
    (r) =>
      x >= r.left - padPx && x <= r.right + padPx && y >= r.top - padPx && y <= r.bottom + padPx,
  )
}

/** First-strong-character inference over a paragraph's logical text (mirrors what dir="auto" does). */
function inferParaRtl(paraLines: TextLine[]): boolean {
  const runs = paraLines
    .flatMap((l) => l.runs)
    .filter((r) => !r.isBullet)
    .sort((a, b) => (a.logicalOrder ?? 0) - (b.logicalOrder ?? 0))
  for (const r of runs) {
    for (const ch of r.text) {
      if (/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(ch)) return true
      // eslint-disable-next-line no-misleading-character-class -- broad strong-LTR ranges; combining marks inside are irrelevant for a per-char strong-direction probe
      if (/[A-Za-z\u00c0-\u058f\u0900-\ud7ff\uf900-\ufdcf]/.test(ch)) return false
    }
  }
  return false
}

/** Layout lines → paragraph grouping (paraStart marks wrap boundaries; missing means an independent paragraph, backward compatible). */
function groupLinesToParagraphs(lines: TextLine[]): TextLine[][] {
  const paras: TextLine[][] = []
  for (const line of lines) {
    if (line.paraStart === false && paras.length) paras[paras.length - 1]!.push(line)
    else paras.push([line])
  }
  return paras
}

/** Preserve the layout engine's glyph fragments so the editor uses the same measured advances as canvas.
 * Extraction merges adjacent fragments back into source model runs by srcRunIdx. */
interface EditorSeg {
  run?: GlyphRun
  srcRun?: number
  text: string
  /** The line the run was laid out in */
  line?: TextLine
  /** A letter of stacked text (wordArtVert): the engine's advance to the next one (px) */
  stackAdvPx?: number
  /** White space the end of a line swallowed: must flow naturally, never get a fixed advance.
   * The layout left it out before measuring the line, so a fixed-width fragment would clip it once
   * an edit reflows it into the middle of a line. Under pre-wrap it hangs invisibly at the original
   * wrap point, so the untouched editor still matches the canvas. */
  natural?: boolean
}

function editorParaRuns(paraLines: TextLine[], stacked = false): EditorSeg[] {
  return sourcePieces(paraLines).map(({ text, srcRun, run, line, swallowed }): EditorSeg => {
    if (!run) return { srcRun, text }
    if (swallowed) return { run, srcRun, text, natural: true }
    // A stacked letter's cell is taller than the 1em CSS gives it: read the pitch back from the column
    if (!stacked) return { run, srcRun, text, line }
    const cellTop = (r: GlyphRun) => r.baselineY - (r.ascentPx ?? r.fontSizePx * 0.8)
    const next = line.runs[line.runs.indexOf(run) + 1]
    const stackAdvPx = (next ? cellTop(next) : line.top + line.height) - cellTop(run)
    return { run, srcRun, text, line, stackAdvPx }
  })
}

/**
 * Bullet preview while editing: the canvas hides this node's text (bullets included), so the
 * paragraph div draws its bullet as a ::before (see .slide-text-editor in styles.css) that
 * fills the hanging indent the layout reserved. Not part of the DOM, so extraction and the
 * caret never see it.
 */
function setEditorBullet(
  p: HTMLElement,
  b: {
    text: string
    image?: string
    font: string
    sizePx: number
    color: string
    bold?: boolean
    widthPx: number
    /** marL − bullet x: how far the ::before hangs into the left margin (widthPx − hangPx = push past marL) */
    hangPx: number
    /** Picture bullet box relative to the paragraph div (px); the ::before only reserves widthPx */
    imageBox?: { x: number; y: number; w: number; h: number }
  },
): void {
  p.style.setProperty('--bullet-w', `${b.widthPx}px`)
  p.style.setProperty('--bullet-hang', `${b.hangPx}px`)
  p.style.setProperty('--bullet-font', displayFontFamily(b.font))
  p.style.setProperty('--bullet-size', `${b.sizePx}px`)
  p.style.setProperty('--bullet-weight', b.bold ? 'bold' : 'normal')
  if (b.image && b.imageBox) {
    // An invisible glyph reserves the indent in the line (an empty inline-block collapses
    // inside the contentEditable); the ::after paints the image over it
    p.dataset.bulletText = '\u00a0'
    p.dataset.bulletImg = '1'
    p.style.setProperty('--bullet-color', 'transparent')
    p.style.setProperty('--bullet-img', `url("${b.image}")`)
    p.style.setProperty('--bullet-x', `${b.imageBox.x}px`)
    p.style.setProperty('--bullet-y', `${b.imageBox.y}px`)
    p.style.setProperty('--bullet-img-w', `${b.imageBox.w}px`)
    p.style.setProperty('--bullet-h', `${b.imageBox.h}px`)
  } else {
    p.dataset.bulletText = b.text
    delete p.dataset.bulletImg
    p.style.setProperty('--bullet-color', b.color)
  }
}

/** Re-derive the ::before after a ribbon bullet toggle on a paragraph div (marks set by applySelectionParagraphFormat). */
function refreshEditorBullet(b: HTMLElement, root: HTMLElement): void {
  const kind = b.dataset.bullet ?? b.dataset.hadBullet
  const side = root.style.writingMode ? 'marginInlineStart' : 'marginLeft'
  const moveBy = (px: number) => {
    const margin = (parseFloat(b.style[side]) || 0) + px
    b.style[side] = margin > 0 ? `${margin}px` : ''
  }
  if (!kind || kind === 'none') {
    // what hung before the text takes its margin with it, and gets it back when it is put on again
    if (b.dataset.bulletText != null) {
      const hang = b.style.getPropertyValue('--bullet-hang')
      moveBy(-(parseFloat(hang) || 0))
      b.dataset.hung = `${b.style.getPropertyValue('--bullet-w')} ${hang}`
    }
    delete b.dataset.bulletText
    delete b.dataset.bulletImg
    b.style.removeProperty('--bullet-w')
    b.style.removeProperty('--bullet-hang')
    return
  }
  // Toggled back on without a glyph pick: the original bullet preview still applies
  if (kind === 'char' && !b.dataset.bulletChar && b.dataset.bulletText && !b.dataset.bulletImg)
    return
  if (kind === 'blip' && !b.dataset.bulletImgSrc && b.dataset.bulletImg) return
  const sample = (b.querySelector('span, a') as HTMLElement | null) ?? b
  const cs = window.getComputedStyle(sample)
  const sizePx = parseFloat(b.style.getPropertyValue('--bullet-size')) || parseFloat(cs.fontSize)
  let widthPx = parseFloat(b.style.getPropertyValue('--bullet-w'))
  let hangPx = parseFloat(b.style.getPropertyValue('--bullet-hang')) || widthPx
  if (!widthPx) {
    // Fresh bullet: hung as far as the engine will write it
    const [width, hang] = (b.dataset.hung ?? '').split(' ').map(parseFloat)
    widthPx = width || bulletHangPx(kind, b.dataset.numType) * editorScale(root)
    hangPx = hang || widthPx
    b.style.textIndent = ''
    moveBy(hangPx)
  }
  let text = '•'
  let font = kind === 'char' ? 'Arial' : cs.fontFamily
  if (kind === 'number') {
    // Same counting as the layout: consecutive numbered siblings of one scheme continue from
    // the first one's start number
    const schemeOf = (el: HTMLElement) =>
      el.dataset.numType ?? el.dataset.hadNumType ?? 'arabicPeriod'
    const scheme = schemeOf(b)
    let n = 0
    let first = b
    for (
      let prev = b.previousElementSibling as HTMLElement | null;
      prev &&
      (prev.dataset.bullet ?? prev.dataset.hadBullet) === 'number' &&
      schemeOf(prev) === scheme;
      prev = prev.previousElementSibling as HTMLElement | null
    ) {
      n++
      first = prev
    }
    const start = parseInt(first.dataset.startAt ?? first.dataset.hadStartAt ?? '', 10) || 1
    text = formatAutoNum(start + n, scheme)
  } else if (kind === 'blip' && b.dataset.bulletImgSrc) {
    // Fresh picture bullet: a cap-height square until the canvas lays it out on commit
    const h = sizePx * 0.75
    setEditorBullet(b, {
      text: '',
      image: b.dataset.bulletImgSrc,
      font,
      sizePx,
      color: cs.color,
      widthPx,
      hangPx,
      imageBox: { x: -hangPx, y: sizePx * 0.3, w: h, h },
    })
    return
  } else if (b.dataset.bulletChar) {
    text = bulletRunText(b.dataset.bulletChar, b.dataset.bulletFont)
    font = b.dataset.bulletFont ?? cs.fontFamily
  }
  setEditorBullet(b, { text, font, sizePx, color: cs.color, widthPx, hangPx })
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
}

/** What holds the text of a model run, and the caret in a blank paragraph: the look of the run.
 *  A linked one is an <a href>, so that execCommand('unlink') and extraction see it natively. */
function runSpan(
  run: GlyphRun,
  srcRun: number | undefined,
  para: number,
  stacked: boolean,
): HTMLElement {
  const span = document.createElement(run.link ? 'a' : 'span')
  span.dataset.runContainer = 'true'
  span.dataset.runPara = String(para)
  if (srcRun != null) span.dataset.srcRun = String(srcRun)
  // A field is one unit, as in PowerPoint: the caret passes it and a delete takes it whole
  if (run.field) {
    span.dataset.field = run.field
    if (run.fieldId) span.dataset.fieldId = run.fieldId
    span.contentEditable = 'false'
  }
  // So is an equation: it shows as it is drawn and goes back as it came
  if (run.equation) {
    span.dataset.equation = run.srcText ?? run.text
    // a copy of the unit, here or in other text, is the same equation
    if (run.equation.xml) span.dataset.omml = run.equation.xml
    span.contentEditable = 'false'
  }
  if (run.link) span.setAttribute('href', run.link)
  if (run.bold) span.style.fontWeight = 'bold'
  if (run.srcBold !== undefined) span.dataset.srcBold = run.srcBold ? '1' : '0'
  if (run.italic) span.style.fontStyle = 'italic'
  // A withheld run is underlined whether or not the model underlines it: the mark's only
  // visible half, and the engine's save paths rewrite `u` from the model, so a run the
  // model does not underline would come back unmarked-looking (and, once committed that
  // way, unreadable). The attribute is what extraction reads the mark back from.
  if (run.redact) span.dataset.redact = run.redact
  const deco = [
    run.underline || run.redact ? 'underline' : '',
    run.strike ? 'line-through' : '',
  ].filter(Boolean)
  if (deco.length) span.style.textDecoration = deco.join(' ')
  else if (run.link) span.style.textDecoration = 'none' // suppress the UA <a> underline
  // one element has one line style: a styled underline takes it before a double strike
  if (run.underline && (run.underlineStyle || run.underlineColor)) {
    styleUnderline(span, run.underlineStyle ?? 'sng', run.underlineColor ?? '')
  } else if (run.strikeDouble) span.style.textDecorationStyle = 'double'
  if (run.strikeDouble) span.dataset.strikeStyle = 'dblStrike'
  // Super/subscript: the initial DOM must restore it (otherwise extraction sends explicit 0/false and wipes the original format)
  if (run.baselinePct) {
    span.style.verticalAlign = run.baselinePct > 0 ? 'super' : 'sub'
    span.dataset.baseline = String(run.baselinePct)
  }
  if (!stacked) span.style.lineHeight = '0'
  // The text is the file's own ("Hello"), shown in capitals. A run in small ones that opens
  // on a lowercase stretch is laid out at the reduced size
  if (run.cap) styleCap(span, run.cap)
  if (run.letterSpacingPt) span.dataset.spc = String(run.letterSpacingPt)
  if (run.kernPt != null) span.dataset.kern = String(run.kernPt)
  if (run.eaFont) span.dataset.eaFont = run.eaFont
  if (run.lang || run.noProof) styleProofing(span, run.lang, run.noProof)
  span.style.fontSize = `${run.capLower ? run.fontSizePx / SMALL_CAP_SCALE : run.fontSizePx}px`
  // Raised text is drawn at two thirds of its size, shrunk text in whole points: as long as
  // the run stands at the size it was given here, that says nothing of the one it has
  if (srcRun != null) span.dataset.shownSize = span.style.fontSize
  if (run.sizePt) span.dataset.sizePt = String(run.sizePt)
  if (run.fontFamily) {
    const display = displayFontFamily(run.fontFamily)
    span.style.fontFamily = display
    // Record what was baked in for display: on extraction, if the first item of the stack is
    // still this, the user didn't change the font — commit the model's original name (data-font),
    // or nothing at all when the model run has no explicit font (run.fontFamily is then a layout
    // default / missing-font substitution like Arial, which must never be written into the file).
    span.dataset.displayFont = firstFontFamily(display)
    if (run.srcFontFamily) span.dataset.font = run.srcFontFamily
    const face = run.srcFontFamily ?? run.fontFamily
    span.dataset.latinFace = run.latinFont ?? face
    if (run.latinFont || isEastAsian(run.text)) span.dataset.eaFace = face
  }
  // With its opacity, which stays in the model: a colour is read back without one
  span.style.color = run.color.startsWith('#') ? run.color : `#${run.color}`
  // Text highlight: extraction reads it back; the main process writes only a real change
  if (run.highlight) span.style.backgroundColor = normalizeCss(run.highlight)
  return span
}

/**
 * Layout lines → the editor's initial DOM: one <div> per model paragraph (data-src-para records
 * the source paragraph index, with paragraph alignment); wrap/word-split fragments merged back
 * into their runs by srcRunIdx (data-src-run), one span per model run; bullet glyphs injected by
 * layout are skipped (not body text; committing them would turn them into text).
 * Font sizes use layout viewport px directly (including scale/autofit fontScale); on commit
 * they're divided by norm back to pt.
 *
 * The flow of the browser is brought as near to the laid-out lines as CSS gets, so that the text
 * goes on as it stands once it is typed into: line and paragraph spacing come from the lines
 * (lnSpc/lineExact/lnSpcReduction baked into height, spcBef/spcAft into the gaps between tops),
 * every fragment has the advance the engine measured. A line is as high as the paragraph's
 * line-height, whatever faces stand in it (theirs count for nothing: line-height 0); one that the
 * layout made higher for a larger run is held open by that run. What is left between the two is
 * taken off by pinPieces, for which the fragments are returned with the runs they stand for.
 *
 * flow = how the lines lie (EditorFlow). Columns are level lines in a vertical writing mode, so
 * everything set here goes by the direction of the text and not by the sides of the box; stacked
 * letters are laid out by the browser alone.
 * Exported so tests can do "layout → DOM → extractParagraphs" round-trip assertions.
 */
export function populateEditorDom(
  div: HTMLElement,
  lines: TextLine[],
  { flow = 'level', naturalFlow = false }: { flow?: EditorFlow; naturalFlow?: boolean } = {},
): EditorPiece[] {
  div.innerHTML = ''
  delete div.dataset.layoutReleased
  const pieces: EditorPiece[] = []
  const stacked = flow === 'stack'
  const columns = flow === 'columns'
  const heightOf = (line: TextLine): number => line.advance ?? line.height
  // The offset of middle/bottom anchoring is baked into the tops of the lines (space before the
  // first paragraph is not kept at the top of a box); the editor anchors with flex
  let prevEnd = lines[0]?.top ?? 0
  groupLinesToParagraphs(lines).forEach((paraLines, pi) => {
    const p = document.createElement('div')
    p.dataset.srcPara = String(pi)
    const first = paraLines[0]!
    const last = paraLines[paraLines.length - 1]!
    const lineHeight = Math.min(...paraLines.map(heightOf))
    if (!stacked) {
      p.style.lineHeight = `${lineHeight}px`
      keepLineLook(p, paraLines, lineHeight)
      const gap = first.top - prevEnd
      // Text that goes on in the next column of the box starts over at the top
      if (gap > 0.01) {
        if (columns) p.style.marginBlockStart = `${gap}px`
        else p.style.marginTop = `${gap}px`
      }
    }
    prevEnd = last.top + heightOf(last)
    // RTL paragraphs (Arabic/Hebrew) align in editing as on canvas: the browser sets direction
    // by the first strong character. An explicit a:pPr rtl can disagree with that inference
    // (TextLine.rtl carries the effective base) — then the browser needs an explicit dir
    const effRtl = first.rtl === true
    p.dir = effRtl === inferParaRtl(paraLines) ? 'auto' : effRtl ? 'rtl' : 'ltr'
    const align = paraLines[0]?.align
    if (align) p.style.textAlign = align
    if (first.para?.align === 'dist') p.style.textAlignLast = 'justify'
    // Body text starts at marL, exactly like the canvas (lists/indent used to snap to the
    // inset edge on entering edit); first-line indent applies only without a bullet
    const marL = (!stacked && first.marLPx) || 0
    const indentBy = (px: number): void => {
      if (columns) p.style.marginInlineStart = `${px}px`
      else p.style.marginLeft = `${px}px`
    }
    if (marL) indentBy(marL)
    if (!stacked && first.marRPx) {
      if (columns) p.style.marginInlineEnd = `${first.marRPx}px`
      else p.style.marginRight = `${first.marRPx}px`
    }
    const indentPx = (!stacked && first.indentPx) || 0
    if (indentPx && !first.runs.some((r) => r.isBullet)) p.style.textIndent = `${indentPx}px`
    const level = paraLines[0]?.level ?? 0
    if (level) {
      p.dataset.level = String(level)
      // Visual indent hint only when the real marL isn't known (the canvas lays out by marL)
      if (!marL && !stacked) indentBy(level * 24)
    }
    // Original bullet kind, for the ribbon's toggle-off semantics while editing
    const bulletRun = first.runs.find((r) => r.isBullet)
    if (!bulletRun && first.para) {
      // a blank list item draws no bullet
      if (first.para.bullet) p.dataset.listed = '1'
      else p.dataset.hadBullet = 'none'
    }
    if (bulletRun) {
      p.dataset.hadBullet = bulletRun.numType ? 'number' : bulletRun.image ? 'blip' : 'char'
      if (bulletRun.numType) p.dataset.hadNumType = bulletRun.numType
      if (bulletRun.startAt != null) p.dataset.hadStartAt = String(bulletRun.startAt)
      const textRun = first.runs.find((r) => !r.isBullet)
      const textX = textRun ? textRun.x : bulletRun.x + bulletRun.widthPx
      // Mirrored (RTL) bullets sit right of the text and get no preview
      if (!stacked && textX > bulletRun.x) {
        setEditorBullet(p, {
          text: bulletRun.text,
          image: bulletRun.image,
          font: bulletRun.fontFamily,
          sizePx: bulletRun.fontSizePx,
          color: normalizeCss(bulletRun.color),
          bold: bulletRun.bold,
          widthPx: textX - bulletRun.x,
          hangPx: marL - bulletRun.x,
          ...(bulletRun.image
            ? {
                imageBox: {
                  x: bulletRun.x - marL,
                  y: bulletRun.baselineY - first.top - (bulletRun.ascentPx ?? bulletRun.fontSizePx),
                  w: bulletRun.widthPx,
                  h: bulletRun.ascentPx ?? bulletRun.fontSizePx,
                },
              }
            : {}),
        })
      }
    }
    // The run a higher line owes its height to
    const tallest = new Set(
      paraLines
        .filter((line) => heightOf(line) > lineHeight + 0.05)
        .map((line) =>
          line.runs
            .filter((r) => !r.isBullet && r.text)
            .reduce<GlyphRun | undefined>(
              (top, r) => (top && top.fontSizePx >= r.fontSizePx ? top : r),
              undefined,
            ),
        ),
    )
    // The font of the last run container: the runs of one text may be set in two
    let spanFont = ''
    for (const { run, line, srcRun, text, stackAdvPx, natural } of editorParaRuns(
      paraLines,
      stacked,
    )) {
      if (run) {
        const prev = p.lastElementChild as HTMLElement | null
        const src = srcRun != null ? String(srcRun) : undefined
        const reuse = prev?.dataset.runContainer === 'true' && prev.dataset.srcRun === src
        const span = reuse ? prev! : runSpan(run, srcRun, pi, stacked)
        if (!reuse) {
          p.appendChild(span)
          if (run.fontFamily) spanFont = displayFontFamily(run.fontFamily)
        }
        if (run.equation && run.image) {
          const img = document.createElement('img')
          img.src = run.image
          img.alt = text
          img.draggable = false
          img.style.width = `${run.widthPx}px`
          img.style.height = `${(run.ascentPx ?? 0) + run.equation.descentPx}px`
          img.style.verticalAlign = `${-run.equation.descentPx}px`
          span.appendChild(img)
          if (line && flow === 'level') pieces.push({ el: span, run, line })
          continue
        }
        const fragment = document.createElement('span')
        fragment.dataset.layoutFragment = 'true'
        fragment.textContent = text
        // Each fragment occupies the exact advance measured by the layout engine. CJK is normally
        // one grapheme per fragment; Latin/SEA keep their script-aware token boundaries. RTL stays
        // in normal inline flow so Chromium can preserve joining and bidirectional shaping.
        // Restored wrap-swallowed spaces (natural) also flow free: their run's widthPx excludes them.
        if (!run.rtl && !stacked && !natural && !naturalFlow) {
          fragment.style.display = 'inline-block'
          if (columns) fragment.style.inlineSize = `${run.widthPx}px`
          else fragment.style.width = `${run.widthPx}px`
          // The UA sheet gives contentEditable overflow-wrap: break-word, and a fixed-width
          // cell is its own wrapping container: a token the browser draws 1px wider than the
          // engine measured ("APP" in a variable-weight CJK face) folded inside its cell into
          // stacked letters. Cells never wrap; overflow spills right like the canvas.
          fragment.style.whiteSpace = 'pre'
        }
        if (line && !natural && tallest.delete(run))
          fragment.style.lineHeight = `${heightOf(line)}px`
        if (run.kerningOff) fragment.style.fontKerning = 'none'
        const display = run.fontFamily && displayFontFamily(run.fontFamily, run.standIn)
        if (display && display !== spanFont) {
          // Its other face, or a character from another font. Marked like the container: the font
          // of the run is not changed by it
          fragment.style.fontFamily = display
          fragment.dataset.displayFont = firstFontFamily(display)
          if (run.srcFontFamily) fragment.dataset.font = run.srcFontFamily
        }
        // Keep the browser editor visually aligned with the canvas renderer. This is display-only:
        // extraction intentionally preserves the source run's PPT letter spacing through srcRun.
        const open = run.justifyExtraPx ?? 0
        const own =
          stackAdvPx != null
            ? stackAdvPx - open - run.fontSizePx
            : (run.letterSpacingPx ?? 0) + letterFit(run)
        const ls = own + open
        if (Math.abs(ls) > 0.05) fragment.style.letterSpacing = `${ls}px`
        // A justified line opens its letters only until it is typed into (releaseFragment)
        if (run.justifyExtraPx) fragment.dataset.ownSpacing = Math.abs(own) > 0.05 ? `${own}px` : ''
        span.appendChild(fragment)
        if (line && !natural) pieces.push({ el: fragment, run, line })
      } else {
        const span = document.createElement('span')
        span.textContent = text
        if (srcRun != null) span.dataset.srcRun = String(srcRun)
        p.appendChild(span)
      }
    }
    if (!p.childNodes.length) {
      // A blank paragraph keeps the look its mark has for what is typed there
      const mark = first.runs.find((r) => !r.isBullet)
      const holder = mark ? p.appendChild(runSpan(mark, mark.srcRunIdx, pi, stacked)) : p
      holder.appendChild(document.createElement('br'))
    } else holdLastLine(p)
    div.appendChild(p)
  })
  return pieces
}

/** Fixed fragment advances align the untouched editor with canvas, but become stale after typing.
 * Release them so inserted/deleted text can reflow naturally. */
export function releaseEditorLayoutConstraints(root: HTMLElement): void {
  if (root.dataset.layoutReleased === 'true') return
  root.dataset.layoutReleased = 'true'
  root.querySelectorAll<HTMLElement>('[data-layout-fragment]').forEach(releaseFragment)
}

/** Release one fragment's fixed advance (stale once its text or format changes). */
function releaseFragment(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement) || el.dataset.layoutFragment !== 'true') return
  el.style.display = ''
  el.style.width = ''
  el.style.inlineSize = ''
  el.style.whiteSpace = ''
  if (el.dataset.ownSpacing !== undefined) el.style.letterSpacing = el.dataset.ownSpacing
}

/** Nearest enclosing layout fragment of a DOM point (bounded by the editor root). */
function fragmentAround(node: Node | null | undefined, root: HTMLElement): HTMLElement | null {
  let el = node instanceof HTMLElement ? node : (node?.parentElement ?? null)
  while (el && el !== root) {
    if (el.dataset.layoutFragment === 'true') return el
    el = el.parentElement
  }
  return null
}

/** The field or equation a node sits in, if any: one unit for the caret. */
function fieldAround(node: Node | null, root: HTMLElement): HTMLElement | null {
  const el = node instanceof HTMLElement ? node : (node?.parentElement ?? null)
  const field = el?.closest<HTMLElement>('[data-field],[data-equation]')
  return field && root.contains(field) ? field : null
}

/**
 * Puts a new equation, typed as LaTeX, at the caret of the open editor; the commit that
 * follows turns it into the equation. False when the caret is not in this editor.
 */
export function placeEquationAtCaret(root: HTMLElement, latex: string): boolean {
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!range || !root.contains(range.startContainer) || fieldAround(range.startContainer, root))
    return false
  const unit = document.createElement('span')
  unit.dataset.equation = latex
  unit.dataset.latex = latex
  unit.contentEditable = 'false'
  unit.textContent = latex
  range.deleteContents()
  range.insertNode(unit)
  range.setStartAfter(unit)
  range.collapse(true)
  return true
}

/** Gives the equation of this paragraph and run a new formula; false when it is not in the editor. */
export function retypeEquation(
  root: HTMLElement,
  para: number,
  run: number,
  latex: string,
): boolean {
  const unit = root.querySelector<HTMLElement>(
    `[data-src-para="${para}"] [data-equation][data-src-run="${run}"]`,
  )
  if (!unit) return false
  unit.dataset.latex = latex
  return true
}

/** The text run nearest an equation in its paragraph: what text typed beside it looks like. */
function textRunNear(unit: HTMLElement): HTMLElement | null {
  const isText = (n: Element | null): n is HTMLElement =>
    n instanceof HTMLElement &&
    n.dataset.runContainer === 'true' &&
    n.dataset.equation == null &&
    n.dataset.field == null
  for (let n = unit.previousElementSibling; n; n = n.previousElementSibling) if (isText(n)) return n
  for (let n = unit.nextElementSibling; n; n = n.nextElementSibling) if (isText(n)) return n
  return null
}

const isParagraph = (n: Node | null): n is HTMLElement =>
  n instanceof HTMLElement && n.dataset.srcPara != null
const isUnit = (n: Node): boolean =>
  n instanceof HTMLElement && (n.dataset.equation != null || n.dataset.field != null)

/**
 * A field or an equation pasted beside itself can land outside every paragraph, with the
 * paragraph it was pasted into cut in two around it (Chromium on Linux does this for a
 * unit that is not editable). The unit and the second half go back into the first, so the
 * paste is what it is elsewhere: more of the same line.
 */
export function rejoinSplitParagraphs(root: HTMLElement): void {
  for (const first of [...root.children]) {
    if (!isParagraph(first) || first.parentElement !== root) continue
    const strays: Node[] = []
    let next = first.nextSibling
    while (next && !isParagraph(next)) {
      strays.push(next)
      next = next.nextSibling
    }
    if (!strays.some(isUnit)) continue
    // the cut left the first half ending in a line break of its own
    // (a run holding only a <br>, or the bare <br> itself)
    const tail = first.lastElementChild
    const breakOnly =
      !!tail &&
      !isUnit(tail) &&
      !tail.textContent &&
      (tail.tagName === 'BR' || !!tail.querySelector('br'))
    if (breakOnly) tail!.remove()
    let last: Node | null = null
    for (const stray of strays) {
      const empty = !isUnit(stray) && !stray.textContent
      if (empty) stray.parentNode?.removeChild(stray)
      else {
        first.appendChild(stray)
        if (isUnit(stray)) last = stray
      }
    }
    if (isParagraph(next) && next.dataset.srcPara === first.dataset.srcPara) {
      while (next.firstChild) first.appendChild(next.firstChild)
      next.remove()
    }
    // the caret goes where the paste left it: right after the unit
    const sel = window.getSelection()
    if (last && sel) {
      const range = document.createRange()
      range.setStartAfter(last)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }
}

/**
 * Text typed right beside a field lands in the paragraph as a bare text node, outside
 * every run: it takes the field's look and traces to its run, as plain text.
 */
export function adoptTextBesideFields(root: HTMLElement): void {
  rejoinSplitParagraphs(root)
  for (const field of root.querySelectorAll<HTMLElement>('[data-field],[data-equation]')) {
    // beside an equation the text is the paragraph's, not the math's
    const donor = field.dataset.equation != null ? textRunNear(field) : field
    if (!donor) continue
    for (const text of [field.previousSibling, field.nextSibling]) {
      if (!(text instanceof Text) || !text.data) continue
      const sel = window.getSelection()
      const caret = sel?.rangeCount && sel.anchorNode === text ? sel.anchorOffset : null
      const span = donor.cloneNode(false) as HTMLElement
      span.removeAttribute('contenteditable')
      delete span.dataset.field
      delete span.dataset.fieldId
      if (donor === field) span.dataset.fieldText = 'true'
      text.replaceWith(span)
      span.appendChild(text)
      // moving the node drops the caret out of it
      if (caret != null) sel!.collapse(text, caret)
    }
  }
}

/** What holds text in its line in the box it was laid out in, and is nothing of its own */
const LAYOUT_STYLES = [
  'line-height',
  'margin-top',
  'margin-block-start',
  'position',
  'left',
  'top',
] as const

/**
 * The numbers the runs and the paragraphs of `root` trace back by hold in it alone, as it is now:
 * each is given the name of that, and the size (pt) its run has, for when it is pasted elsewhere.
 */
export function nameTraces(root: HTMLElement, id: string): void {
  let hash = 5381
  for (const ch of id + root.innerHTML) hash = (hash * 33) ^ ch.codePointAt(0)!
  root.dataset.traces = (hash >>> 0).toString(36)
  for (const el of root.querySelectorAll<HTMLElement>('[data-src-para],[data-src-run]')) {
    el.dataset.traces = root.dataset.traces
    if (el.dataset.runContainer && !el.dataset.sizePt)
      el.dataset.sizePt = String(pxToPt(parseFloat(el.style.fontSize), editorScale(root)))
  }
}

/**
 * What a selection is copied as. Chromium copies text within one run as a bare styled span, without
 * what makes a field one, and every size in the pixels it is drawn at here. So it is the editor's own
 * elements, without what holds them in their lines and with their sizes in points: the content of
 * one paragraph as it stands, several as paragraphs of their own.
 */
export function selectionMarkup(root: HTMLElement): { html: string; text: string } | null {
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!range || range.collapsed || !root.contains(range.commonAncestorContainer)) return null
  const holder = document.createElement('div')
  holder.appendChild(range.cloneContents())
  // text from inside a run comes without it
  const inside = range.commonAncestorContainer
  let at = inside instanceof HTMLElement ? inside : inside.parentElement!
  for (; at !== root && at.tagName !== 'DIV'; at = at.parentElement!) {
    const around = at.cloneNode() as HTMLElement
    around.append(...holder.childNodes)
    holder.append(around)
  }
  // and text typed where there was none has the look of the box
  for (const line of [holder, ...holder.querySelectorAll('div')])
    for (const node of [...line.childNodes]) {
      const own = '[data-run-container]'
      if (node instanceof HTMLElement && (node.matches(`div,${own}`) || node.querySelector(own)))
        continue
      const span = document.createElement('span')
      const { color, fontFamily, fontSize } = root.style
      Object.assign(span.style, { color, fontFamily, fontSize })
      span.dataset.typed = '' // see OWN_COPY
      node.replaceWith(span)
      span.append(node)
    }
  const paragraphs = [...holder.querySelectorAll<HTMLElement>('[data-src-para]')]
  if (paragraphs.length === 1) paragraphs[0]!.replaceWith(...paragraphs[0]!.childNodes)
  for (const el of holder.querySelectorAll<HTMLElement>('[style]')) {
    releaseFragment(el)
    LAYOUT_STYLES.forEach((name) => el.style.removeProperty(name))
    const { fontSize } = el.style
    if (!fontSize) continue
    const { shownSize, sizePt } = el.dataset
    const pt = shownSize === fontSize && sizePt
    el.style.fontSize = `${pt || pxToPt(parseFloat(fontSize), editorScale(root))}pt`
    // runs of spaces, and the breaks in a paragraph
    el.style.whiteSpace = 'pre-wrap'
  }
  // the copy of a field is another field; and where a box has no name for them (nameTraces), what a
  // run or a paragraph traces back to is another one wherever it is pasted
  const traced = root.dataset.traces !== undefined
  for (const el of holder.querySelectorAll<HTMLElement>(
    traced ? '[data-field][data-src-run]' : '[data-src-run],[data-src-para]',
  )) {
    delete el.dataset.srcRun
    delete el.dataset.srcPara
  }
  if (paragraphs.length < 2)
    return { html: holder.innerHTML, text: (holder.textContent ?? '').replaceAll(MARK, '') }
  const lines: string[] = []
  let beside = false
  for (const node of holder.childNodes) {
    const paragraph = paragraphs.includes(node as HTMLElement)
    if (paragraph || !beside) lines.push(node.textContent ?? '')
    else lines[lines.length - 1] += node.textContent ?? ''
    beside = !paragraph
  }
  return { html: holder.innerHTML, text: lines.join('\n').replaceAll(MARK, '') }
}

/**
 * Takes in what was pasted. Text of another box traces to nothing here: it is text of its own, of the
 * size it has there. Sizes come in points (selectionMarkup, and other programs) and are shown as the
 * others here are.
 */
export function adoptPasted(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-traces]')) {
    const { traces, runContainer, srcRun, shownSize, sizePt } = el.dataset
    if (traces === root.dataset.traces && !(runContainer && srcRun === undefined)) {
      if (el.style.fontSize.endsWith('pt')) el.style.fontSize = shownSize ?? ''
      continue
    }
    for (const key of ['traces', 'srcRun', 'runPara', 'srcPara'] as const) delete el.dataset[key]
    el.querySelectorAll<HTMLElement>('[data-fit]').forEach((sized) => delete sized.dataset.fit)
    if (runContainer) el.style.fontSize = `${sizePt}pt`
  }
  const lines = new Set<HTMLElement | null>()
  for (const el of root.querySelectorAll<HTMLElement>(
    '[style*="font-size"],[data-run-container]',
  )) {
    const { fontSize, lineHeight } = el.style
    const pt = fontSize.endsWith('pt') && parseFloat(fontSize)
    if (pt) showSize(el, pt, shrunkPt(pt, fitAround(el)), root)
    if (pt || (el.dataset.runContainer && !lineHeight)) lines.add(el.closest('[data-line-ratio]'))
  }
  lines.forEach((line) => line && refitLines(line))
}

/** Release only the fragments an edit touches (the given target ranges plus the current
 * selection; a collapsed caret also frees its neighbor fragments — Backspace/Delete at a
 * fragment edge mutates them). Untouched fragments keep their canvas-measured advances, so
 * the rest of the text stays put: releasing everything on the first keystroke re-measured
 * and re-wrapped the whole box with browser rules (natural advances + CJK line-break
 * prohibitions the canvas engine doesn't apply) and made all the text visibly jump.
 * Exported for tests. */
export function releaseFragmentsAtEdit(
  root: HTMLElement,
  targetRanges: readonly AbstractRange[] = [],
): void {
  const ranges: AbstractRange[] = [...targetRanges]
  const sel = window.getSelection()
  if (sel?.rangeCount && root.contains(sel.anchorNode)) ranges.push(sel.getRangeAt(0))
  if (!ranges.length) return
  for (const r of ranges) unpinFar(root, r)
  const frags = [...root.querySelectorAll<HTMLElement>('[data-layout-fragment]')]
  for (const r of ranges) {
    if (r.collapsed) {
      const f = fragmentAround(r.startContainer, root)
      if (!f) continue
      const i = frags.indexOf(f)
      releaseFragment(f)
      releaseFragment(frags[i - 1])
      releaseFragment(frags[i + 1])
      continue
    }
    // Ranged edit (selection replace/delete, execCommand format): free every intersecting fragment
    const live =
      r instanceof Range
        ? r
        : (() => {
            const x = document.createRange()
            x.setStart(r.startContainer, r.startOffset)
            x.setEnd(r.endContainer, r.endOffset)
            return x
          })()
    for (const f of frags) if (live.intersectsNode(f)) releaseFragment(f)
  }
}

/** The frame level text is edited in when the box turns its text a quarter: as wide as it is high,
 *  around the same middle. */
function turnedBox<B extends ShapeRenderNode['box']>(box: B): B {
  return {
    ...box,
    x: box.x + (box.w - box.h) / 2,
    y: box.y + (box.h - box.w) / 2,
    w: box.h,
    h: box.w,
  }
}

type Insets = { l: number; t: number; r: number; b: number }

/** The sides of a box as the text turned `turn` degrees in it has them. */
const turnedInsets = ({ l, t, r, b }: Insets, turn: number): Insets =>
  turn === 90
    ? { l: t, t: r, r: b, b: l }
    : turn === 270
      ? { l: b, t: l, r: t, b: r }
      : { l, t, r, b }

export function TextEditOverlay({
  node,
  scale,
  standby = false,
  onStart,
  onCommit,
  onCancel,
  onTabNav,
  onNextPlaceholder,
  caretPoint,
  selectAll,
  clear,
  onFollowLink,
  frameColor = '#232425',
  zoom = 1,
  onFrameDrag,
  onContextMenu,
  isTableCell = false,
  onArrowNav,
  onExtendCellSelection,
  onSelectAllCells,
  onDragExitCell,
  onPasteTableGrid,
  onPasteObjects,
  onEditEquation,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const exitingRef = useRef(false)
  const populatedIdRef = useRef<string | null>(null)
  const dragExitCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => dragExitCleanupRef.current?.(), [])

  // The edit frame lives inside the CSS-scaled stage: during a zoom gesture only the
  // transform advances, so the zoom-compensated outline would thicken and then snap at
  // commit. Counter-scale it per previewed frame, same as the selection chrome.
  useEffect(() => {
    const onPreview = (e: Event) => {
      const z = (e as CustomEvent<number>).detail
      const el = frameRef.current
      if (typeof z !== 'number' || !el) return
      el.style.outlineWidth = `${2 / (globalThis.devicePixelRatio || 1) / Math.max(z, 0.1)}px`
    }
    window.addEventListener(ZOOM_PREVIEW_EVENT, onPreview)
    return () => window.removeEventListener(ZOOM_PREVIEW_EVENT, onPreview)
  }, [])

  // bodyPr vert. vert and vert270 are level text in a box turned a quarter, so they are edited as
  // level text in a frame turned the same way. The upright letters of the other two need a
  // vertical writing mode: eaVert has columns from right to left with Latin text lying in them,
  // the stacked ones have every letter upright, their columns from either side.
  const vertMode = node.text?.vert
  const turn = vertMode === 'vert' ? 90 : vertMode === 'vert270' ? 270 : 0
  const flow: EditorFlow =
    vertMode === 'eaVert'
      ? 'columns'
      : vertMode === 'wordArtVert' || vertMode === 'wordArtVertRtl'
        ? 'stack'
        : 'level'
  const vertText = flow !== 'level'
  const leftFirst = vertMode === 'wordArtVert'
  const levelLines = node.text?.levelLines ?? node.text?.lines ?? []
  const box = turn ? turnedBox(node.box) : node.box
  // A shape with no text body yet: preview the body setText is about to create so the
  // content does not jump between typing and commit. Every fresh body gets the standard
  // bodyPr insets (createTextBody writes them unconditionally); only an autoshape also
  // gets the centered anchor/alignment — keep both halves in step with setText.
  const freshBody = !isTableCell && !node.text && node.type === 'shape'
  const fresh = freshBody && !node.placeholder && !node.txBox
  const insets =
    (node.text?.insets && turnedInsets(node.text.insets, turn)) ??
    (freshBody
      ? {
          l: emuToPx(DEFAULT_INSETS_EMU.l, scale),
          t: emuToPx(DEFAULT_INSETS_EMU.t, scale),
          r: emuToPx(DEFAULT_INSETS_EMU.r, scale),
          b: emuToPx(DEFAULT_INSETS_EMU.b, scale),
        }
      : { l: 0, t: 0, r: 0, b: 0 })
  const anchor = node.text?.anchor ?? (fresh ? 'middle' : 'top')
  // Editing uses layout viewport px directly (including viewport scale and autofit fontScale): layout height =
  // visual height, so the edit box isn't inflated; on commit extractParagraphs divides by norm back to model pt
  const norm = scale * (node.text?.fontScale ?? 1) || 1
  const wrap = node.text?.wrap !== false
  // spAutoFit boxes follow their content live (the commit writes the same size back into the
  // model): a nowrap body grows in width, a wrapping one in height — PowerPoint's click-to-type box
  const growH = node.text?.autofit === 'resize' && !turn
  const growW = growH && !wrap
  const columnCount = flow === 'level' ? (node.text?.columns?.count ?? 1) : 1
  const firstRun =
    node.text?.lines[0]?.runs.find((r) => !r.isBullet) ?? node.text?.lines[0]?.runs[0]
  // Fallback = the layout engine's 18pt default in px, so typing into an empty body
  // matches the canvas line height (18*norm would be px-as-pt: 13.5pt)
  const baseFontSize = firstRun?.fontSizePx ?? ((18 * 96) / 72) * norm
  const baseColor = normalizeCss(firstRun?.color ?? '#000')
  const baseFont = displayFontFamily(firstRun?.fontFamily ?? 'Calibri')

  // Initial content: see populateEditorDom; snapshot the initial extraction, unchanged commits go through onCancel
  // (no empty undo step / no dirty flag — opening to look and clicking away isn't an edit)
  const initialRef = useRef<string>('')
  const open = () => {
    const div = ref.current
    if (!div) return
    populatedIdRef.current = node.id
    exitingRef.current = false
    div.dataset.scale = String(scale)
    div.dataset.norm = String(norm) // The ribbon helpers for font size increase/decrease/set take the conversion factor from here
    if (norm < scale) div.dataset.fit = String(node.text?.fontScale)
    else delete div.dataset.fit
    const lines = flow === 'stack' ? (node.text?.lines ?? []) : levelLines
    const pieces = populateEditorDom(div, lines, { flow, naturalFlow: isTableCell })
    if (frameRef.current) {
      pinPieces(frameRef.current, pieces, flow, insets, levelLines, node.text?.lines)
    }
    nameTraces(div, node.sourceId)
    initialRef.current = JSON.stringify(extractParagraphs(div, norm))
    openHistory?.close()
    openHistory = new EditHistory(div)
    div.focus()
    const sel = window.getSelection()
    if (sel && (selectAll || clear)) {
      const range = document.createRange()
      range.selectNodeContents(div)
      sel.removeAllRanges()
      sel.addRange(range)
      if (clear) document.execCommand('delete')
      return
    }
    if (sel) {
      if (caretPoint?.from && caretPoint.x != null && caretPoint.y != null) {
        const r1 = document.caretRangeFromPoint?.(caretPoint.from.x, caretPoint.from.y) ?? null
        const r2 = document.caretRangeFromPoint?.(caretPoint.x, caretPoint.y) ?? null
        if (r1 && r2 && div.contains(r1.startContainer) && div.contains(r2.startContainer)) {
          const forward = r1.compareBoundaryPoints(Range.START_TO_START, r2) <= 0
          const start = forward ? r1 : r2
          const end = forward ? r2 : r1
          const range = document.createRange()
          range.setStart(start.startContainer, start.startOffset)
          range.setEnd(end.startContainer, end.endOffset)
          sel.removeAllRanges()
          sel.addRange(range)
          return
        }
      }
      if (caretPoint?.place === 'start') return sel.collapse(div, 0)
      if (caretPoint?.place === 'end') return sel.collapse(...endOf(div))
      // Caret at the click point (double-click selects the word there); no coordinates/no hit → caret to end
      const hit =
        caretPoint?.x != null && caretPoint?.y != null
          ? (document.caretRangeFromPoint?.(caretPoint.x, caretPoint.y) ?? null)
          : null
      const unit = hit && fieldAround(hit.startContainer, div)
      if (hit && unit) {
        // a point on a field: the caret goes to its nearer side, a double-click takes it whole
        const rect = unit.getBoundingClientRect()
        hit.selectNode(unit)
        if (caretPoint?.select !== 'word') hit.collapse(caretPoint!.x! < rect.left + rect.width / 2)
        sel.removeAllRanges()
        sel.addRange(hit)
      } else if (hit && div.contains(hit.startContainer)) {
        sel.removeAllRanges()
        sel.addRange(hit)
        if (caretPoint?.select === 'word') {
          const s = sel as Selection & {
            modify?: (alter: string, dir: string, granularity: string) => void
          }
          s.modify?.('move', 'backward', 'word')
          s.modify?.('extend', 'forward', 'word')
        }
      } else sel.collapse(...endOf(div))
    }
  }
  useEffect(() => {
    // Background slide updates (e.g. previous cell's async commit landing) must not wipe live DOM
    // edits. There are none in an editor that stands by: it has the text for as long as the focus
    if (standby ? document.activeElement === ref.current : populatedIdRef.current !== node.id)
      open()
  }, [node, norm, caretPoint, selectAll, clear, standby])

  const shrinks =
    !standby &&
    node.text?.autofit === 'shrink' &&
    flow === 'level' &&
    !turn &&
    columnCount === 1 &&
    !isTableCell
  useEffect(() => {
    const div = ref.current
    if (!shrinks || !div) return
    const { fontScale, lnSpcReduction = 0 } = node.text!
    const title = /^(?:title|ctrTitle)$/.test(node.placeholder ?? '')
    const fit = new LiveFit(div, box.h, { fontScale, lnSpcReduction }, title)
    return () => fit.close()
  }, [shrinks, node.id])

  // The first letter is on its way to an editor that stands by; the text is edited from here on
  const beginRef = useRef<(() => void) | null>(null)
  beginRef.current = standby && onStart ? () => flushSync(onStart) : null

  const commit = () => {
    if (standby || exitingRef.current) return
    exitingRef.current = true
    dragExitCleanupRef.current?.()
    savedSel = null
    const div = ref.current
    if (!div) return onCancel()
    leaveMark()
    adoptTextBesideFields(div)
    const paras = extractParagraphs(div, norm)
    if (JSON.stringify(paras) === initialRef.current) return onCancel()
    onCommit(paras)
  }

  /** Current content for a navigate-away hand-off; null when unchanged so the host can skip the commit */
  const changedParagraphs = (): EditParagraph[] | null | undefined => {
    const div = ref.current
    if (!div) return undefined
    leaveMark()
    adoptTextBesideFields(div)
    const paras = extractParagraphs(div, norm)
    return JSON.stringify(paras) === initialRef.current ? null : paras
  }

  // Targeted layout release (native listeners: React's onBeforeInput synthetic event does
  // not map to the real `beforeinput`). beforeinput sees the pre-mutation target ranges
  // (Backspace at a fragment edge deletes into the neighbor); the input listener covers
  // execCommand formatting (bold/font — width-changing, fires input without beforeinput).
  useEffect(() => {
    const div = ref.current
    if (!div) return
    const onBeforeInput = (ev: InputEvent) => {
      // before it only typing is for the text, all else is for the slide
      if (beginRef.current && ev.inputType !== 'insertText') return ev.preventDefault()
      beginRef.current?.()
      releaseFragmentsAtEdit(div, ev.getTargetRanges?.() ?? [])
      if (ev.isComposing || autocorrecting) return
      const { inputType } = ev
      openHistory?.expect(false)
      const switched = KEY_FORMATS[inputType]
      if (switched) toggleFormat(switched)
      const taken =
        !!switched ||
        (inputType === 'insertText'
          ? !!ev.data && autocorrectTyped(div, ev.data)
          : inputType === 'insertParagraph'
            ? enterTyped(div)
            : inputType === 'deleteContentBackward'
              ? takeBulletAtCaret(div)
              : inputType.startsWith('history') &&
                stepEditHistory(inputType === 'historyRedo' ? 1 : -1) !== null)
      if (taken) ev.preventDefault()
      else if (EDITS.test(inputType)) {
        openHistory?.expect(true)
        // one that changes nothing has no input event
        setTimeout(() => openHistory?.expect(false))
      }
    }
    const onInput = (ev: Event) => {
      releaseFragmentsAtEdit(div)
      const { inputType, isComposing } = ev as InputEvent
      // an IME holds its text node until the composition ends
      if (isComposing) return
      settleMark()
      if (/^insertFrom(?:Paste|Drop)$/.test(inputType)) adoptPasted(div)
      adoptTextBesideFields(div)
      // a format is made of several commands, and counts when all of them are done
      if (autocorrecting || !EDITS.test(inputType)) return
      openHistory?.take(inputType)
      openHistory?.expect(false)
    }
    const onCompositionStart = () => {
      beginRef.current?.()
      openHistory?.compose(true)
    }
    const onCompositionEnd = () => {
      settleMark()
      adoptTextBesideFields(div)
      openHistory?.compose(false)
    }
    const onSelectionChange = () => {
      caretMoved(div)
      openHistory?.move()
    }
    div.addEventListener('beforeinput', onBeforeInput)
    div.addEventListener('input', onInput)
    div.addEventListener('compositionstart', onCompositionStart)
    div.addEventListener('compositionend', onCompositionEnd)
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      div.removeEventListener('beforeinput', onBeforeInput)
      div.removeEventListener('input', onInput)
      div.removeEventListener('compositionstart', onCompositionStart)
      div.removeEventListener('compositionend', onCompositionEnd)
      document.removeEventListener('selectionchange', onSelectionChange)
      openHistory?.close()
      openHistory = null
    }
  }, [])

  // While focus is parked on a keep-edit control the editor is already blurred, so its
  // onBlur can't fire again — a press anywhere else must still commit instead of silently dropping the edit
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => {
    const onDown = (ev: MouseEvent) => {
      const div = ref.current
      if (!div || div.contains(document.activeElement)) return
      const t = ev.target instanceof Element ? ev.target : null
      if (t && (div.parentElement?.contains(t) || t.closest('[data-keep-edit]'))) return
      commitRef.current()
    }
    document.addEventListener('mousedown', onDown, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      savedSel = null
    }
  }, [])

  return (
    // Outer layer = the whole text box (the edit-frame border is drawn here);
    // inner contentEditable edits in place with a transparent background (the canvas already hides this node's text), flex implements the vertical anchor.
    // Height fixed to the shape box (unless spAutoFit grows it): overflowing content shows past it;
    // border uses outline (takes no layout space) so the inner usable size matches canvas layout exactly
    <div
      ref={frameRef}
      style={{
        position: 'absolute',
        left: box.x,
        top: box.y,
        width: growW && !vertText ? 'max-content' : box.w,
        minWidth: growW && !vertText ? box.w : undefined,
        height: growH && !vertText ? 'auto' : box.h,
        minHeight: growH && !vertText ? box.h : undefined,
        // Never mirrored: the canvas mirrors a flipped shape's text back (NodeBody), and a
        // top-bottom flip turns it half round
        transform: `rotate(${(box.rotationDeg ?? 0) + (box.flipV ? 180 : 0) + turn}deg)`,
        transformOrigin: 'center center',
        zIndex: 20,
        display: 'flex',
        // Vertical text: the row direction keeps the anchor mapping (top = the
        // flow-start edge, like the engine's anchoring)
        flexDirection: vertText ? (leftFirst ? 'row' : 'row-reverse') : 'column',
        justifyContent:
          anchor === 'middle' ? 'center' : anchor === 'bottom' ? 'flex-end' : 'flex-start',
        // 2 device px, zoom-compensated: the canvas is CSS-scaled, and 2 CSS px reads
        // twice as heavy on retina displays
        outline: `${2 / (globalThis.devicePixelRatio || 1) / Math.max(zoom, 0.1)}px solid ${frameColor}`,
        ...(standby ? { opacity: 0, pointerEvents: 'none' } : {}),
      }}
      onMouseMove={(e) => {
        const frame = frameRef.current
        const div = ref.current
        if (!frame || !div || !onFrameDrag) return
        frame.style.cursor = pressOnEditFrame(div, e.target, e.clientX, e.clientY) ? 'move' : ''
      }}
      onMouseDown={(e) => {
        if (onDragExitCell && e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
          dragExitCleanupRef.current?.()
          const onMove = (ev: MouseEvent) => {
            if ((ev.buttons & 1) === 0) {
              dragExitCleanupRef.current?.()
              return
            }
            const frame = frameRef.current
            if (!frame) return
            const r = frame.getBoundingClientRect()
            const outside =
              ev.clientX < r.left - 2 ||
              ev.clientX > r.right + 2 ||
              ev.clientY < r.top - 2 ||
              ev.clientY > r.bottom + 2
            if (!outside) return
            if (exitingRef.current) return
            const paras = changedParagraphs()
            if (!onDragExitCell(paras ?? null, ev)) return
            dragExitCleanupRef.current?.()
            exitingRef.current = true
            savedSel = null
            window.getSelection()?.removeAllRanges()
          }
          const onUp = () => dragExitCleanupRef.current?.()
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          dragExitCleanupRef.current = () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            dragExitCleanupRef.current = null
          }
        }
        if (!onFrameDrag || e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey) return
        const div = ref.current
        if (!div || !pressOnEditFrame(div, e.target, e.clientX, e.clientY)) return
        e.preventDefault()
        commit()
        onFrameDrag(e.nativeEvent)
      }}
    >
      <div
        ref={ref}
        className={standby ? undefined : 'slide-text-editor'}
        data-standby={standby || undefined}
        contentEditable
        spellCheck
        suppressContentEditableWarning
        onFocus={() => {
          if (standby) open()
        }}
        onBlur={(e) => {
          if (standby) return e.currentTarget.replaceChildren()
          // Keep-edit controls (font size input, native color picker) take focus without committing;
          // they save/restore the selection and apply to it instead of element-level
          const to = e.relatedTarget instanceof Element ? e.relatedTarget : null
          if (to?.closest('[data-keep-edit]')) return
          commit()
        }}
        onPaste={(e) => {
          const { currentTarget: div, clipboardData } = e
          const text = clipboardData?.getData('text/plain') ?? ''
          const html = standby ? '' : (clipboardData?.getData('text/html') ?? '')
          const outside = html && !OWN_COPY.test(html) ? readPastedHtml(html) : null
          const cells = outside?.tables.length && !outside.paragraphs.length
          if (onPasteTableGrid && text && (text.includes('\t') || cells)) {
            e.preventDefault()
            if (exitingRef.current) return
            exitingRef.current = true
            savedSel = null
            onPasteTableGrid(changedParagraphs() ?? null, parseTsvGrid(text))
            return
          }
          if (standby) return
          if (onPasteObjects && (outside?.tables.length ? !isTableCell : !outside && !text)) {
            e.preventDefault()
            onPasteObjects()
          } else if (outside?.paragraphs.length) {
            e.preventDefault()
            // a cell holds no table: there the words of one are text
            pasteOutside(div, outside.tables.length ? plainParagraphs(text) : outside)
          }
        }}
        onCopy={(e) => {
          const picked = selectionMarkup(e.currentTarget)
          if (!picked) return
          e.preventDefault()
          e.clipboardData.setData('text/html', picked.html)
          e.clipboardData.setData('text/plain', picked.text)
        }}
        onCut={(e) => {
          const picked = selectionMarkup(e.currentTarget)
          if (!picked) return
          e.preventDefault()
          e.clipboardData.setData('text/html', picked.html)
          e.clipboardData.setData('text/plain', picked.text)
          document.execCommand('delete')
        }}
        onDoubleClick={(e) => {
          const unit = (e.target as HTMLElement).closest<HTMLElement>('[data-equation]')
          const para = unit?.closest<HTMLElement>('[data-src-para]')
          const run = parseInt(unit?.dataset.srcRun ?? '', 10)
          if (para && !Number.isNaN(run)) onEditEquation?.(parseInt(para.dataset.srcPara!, 10), run)
        }}
        onContextMenu={(e) => {
          if (!onContextMenu) return
          e.preventDefault()
          e.stopPropagation()
          if (standby) return
          saveEditSelection()
          onContextMenu(e.clientX, e.clientY, window.getSelection()?.isCollapsed ?? true)
        }}
        onClick={(e) => {
          // ⌘/Ctrl+click follows a run link (plain clicks keep editing, matching PowerPoint)
          if (!(e.metaKey || e.ctrlKey) || !onFollowLink) return
          const a = e.target instanceof Node ? linkAround(e.target) : null
          const target = a && decodeLinkTarget(a.getAttribute('href'))
          if (target) {
            e.preventDefault()
            onFollowLink(target)
          }
        }}
        onKeyDown={(e) => {
          if (standby) {
            // these would move the caret, unseen
            if (/^(?:Home|End|Page)/.test(e.key)) e.preventDefault()
            return
          }
          if (!e.nativeEvent.isComposing) {
            const chord =
              (e.metaKey || e.ctrlKey) && !e.altKey ? shortcutLetterOf(e.nativeEvent) : null
            if (chord === 'z' || chord === 'y') {
              // left to the shortcuts of the deck when the text has no more steps
              if (stepEditHistory(chord === 'y' || e.shiftKey ? 1 : -1)) e.preventDefault()
              return
            }
            if (/^(?:Arrow|Home|End|Page|Backspace|Delete)/.test(e.key)) leaveMark()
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
          if (e.key === 'Home' || e.key === 'End') {
            // Fixed-width inline-block fragments trap Chromium's Home/End inside one word span
            if (ref.current) releaseEditorLayoutConstraints(ref.current)
          }
          if (e.key === 'Escape' || e.key === 'F2') {
            // Esc / F2 = commit the text and return to shape-selected state (input not lost);
            // when unchanged, commit internally goes through onCancel and produces no history step
            e.preventDefault()
            e.stopPropagation()
            commit()
          } else if (e.key === 'Enter' && e.ctrlKey && onNextPlaceholder) {
            e.preventDefault()
            if (exitingRef.current) return
            exitingRef.current = true
            const paras = changedParagraphs()
            if (paras !== undefined) onNextPlaceholder(paras)
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            commit()
          } else if (
            onSelectAllCells &&
            (e.metaKey || e.ctrlKey) &&
            !e.altKey &&
            !e.shiftKey &&
            e.key.toLowerCase() === 'a'
          ) {
            const div = ref.current
            const sel = window.getSelection()
            const allText = div?.textContent ?? ''
            const selectedAll = !allText || (sel?.toString() ?? '').length >= allText.length
            if (selectedAll) {
              e.preventDefault()
              if (exitingRef.current) return
              exitingRef.current = true
              savedSel = null
              onSelectAllCells(changedParagraphs() ?? null)
            }
          } else if (arrowDir && !e.metaKey && !e.ctrlKey && !e.altKey && ref.current) {
            const div = ref.current
            if (!e.shiftKey && onArrowNav && isCaretAtEditorEdge(div, arrowDir)) {
              if (exitingRef.current) return
              if (onArrowNav(changedParagraphs() ?? null, arrowDir)) {
                e.preventDefault()
                exitingRef.current = true
                savedSel = null
              }
              return
            }
            if (e.shiftKey && onExtendCellSelection) {
              const sel = window.getSelection()
              const allText = div.textContent ?? ''
              const atEdge =
                !allText ||
                (sel?.isCollapsed && isCaretAtEditorEdge(div, arrowDir)) ||
                (sel && !sel.isCollapsed && sel.toString().length >= allText.length)
              if (atEdge) {
                if (exitingRef.current) return
                if (onExtendCellSelection(changedParagraphs() ?? null, arrowDir)) {
                  e.preventDefault()
                  exitingRef.current = true
                  savedSel = null
                }
                return
              }
            }
          } else if (e.key === 'Tab' && onTabNav) {
            // Table cells: Tab commits and jumps to the next cell / Shift+Tab previous;
            // block the default focus move (otherwise blur falsely triggers commit-and-exit)
            e.preventDefault()
            if (exitingRef.current) return
            const paras = changedParagraphs()
            if (paras !== undefined) {
              savedSel = null
              onTabNav(paras, e.shiftKey ? -1 : 1)
            }
          } else if (e.key === 'Tab') {
            // Tab types a tab, or moves the selected paragraphs a level in; Shift+Tab a level out
            e.preventDefault()
            const selNow = window.getSelection()
            if (!ref.current || !selNow?.rangeCount) return
            const range = selNow.getRangeAt(0)
            if (!e.shiftKey && tabTypesCharacter(ref.current, range)) {
              document.execCommand('insertText', false, '\t')
            } else shiftIndentLevel(ref.current, range, e.shiftKey ? -1 : 1)
          } else if (e.key === 'Enter' && e.shiftKey) {
            // Shift+Enter = in-paragraph soft break (<a:br/>). The default behavior inserts <br>,
            // and execCommand('insertText','\n') splits the div in Chromium — both become paragraph splits,
            // so the only way is manually inserting a "\n" text node via Range (displayed in place as a line break under pre-wrap)
            e.preventDefault()
            const div = ref.current
            const sel = window.getSelection()
            if (div && sel?.rangeCount) {
              releaseFragmentsAtEdit(div)
              const range = sel.getRangeAt(0)
              breakLine(div, range)
              sel.removeAllRanges()
              sel.addRange(range)
              openHistory?.take('insertLineBreak')
            }
          }
        }}
        style={{
          // wrap=none: no wrapping (width follows content, same as the canvas overflow behavior); soft-break \n still breaks via pre.
          // insets use padding not margin: paragraph divs' marginTop (paragraph spacing) must not collapse with the root node
          width: wrap
            ? isTableCell
              ? box.w
              : Math.max(box.w, 40 + insets.l + insets.r)
            : 'max-content',
          // nowrap keeps max-content growth for overflow, but never below the box width:
          // a narrower block would defeat per-paragraph text-align (centered titles would
          // visually snap left on entering edit) — the canvas centers within the box.
          // A growing box takes the box width alone: the 40px floor would inflate the
          // 19px click-to-type box and snap back on commit
          minWidth: wrap ? undefined : growW ? box.w : Math.max(box.w, 40 + insets.l + insets.r),
          // Only an empty body needs a synthetic height (so typing matches the canvas line
          // height); inflating a laid-out body distorts the flex vertical anchor — a
          // middle-anchored single line with tight spacing sat a few px too high in edit
          minHeight: node.text?.lines.length ? undefined : baseFontSize * 1.2 + insets.t + insets.b,
          // extractParagraphs reads the root alignment back, so the fresh-shape preview
          // is also what gets committed
          ...(fresh ? { textAlign: 'center' as const } : {}),
          padding: `${insets.t}px ${insets.r}px ${insets.b}px ${insets.l}px`,
          fontSize: baseFontSize,
          fontFamily: baseFont,
          color: baseColor,
          lineHeight: 1.2,
          outline: 'none',
          background: 'transparent',
          caretColor: baseColor,
          boxSizing: 'border-box',
          whiteSpace: wrap ? 'pre-wrap' : 'pre',
          tabSize: `${Math.max(emuToPx(914400, scale), 1)}px`,
          // bodyPr numCol: the text goes on at the top of the next column when it reaches the
          // bottom of the box
          ...(columnCount > 1
            ? {
                columnCount,
                columnGap: emuToPx(node.text?.columns?.gapEmu ?? 0, scale),
                columnFill: 'auto' as const,
                height: box.h,
              }
            : {}),
          // Vertical editing: the browser lays out real vertical text (upright CJK, rotated
          // Latin). The block axis is horizontal, so width follows content (columns) and the
          // row flex stretch pins the height to the box so wrap breaks columns at box height.
          ...(vertText
            ? {
                writingMode: leftFirst ? ('vertical-lr' as const) : ('vertical-rl' as const),
                textOrientation: flow === 'stack' ? ('upright' as const) : ('mixed' as const),
                width: 'max-content',
                minWidth: undefined,
                minHeight: undefined,
                // Keep natural column width: overflow spills left (the flow direction), it
                // must not compress into extra column breaks
                flexShrink: 0,
              }
            : {}),
        }}
      />
    </div>
  )
}

/** css text-align → paragraph align (start/empty treated as unspecified, main process falls back to the original value). */
function cssAlign(v: string): EditParagraph['align'] | undefined {
  if (v === 'left' || v === 'center' || v === 'right' || v === 'justify') return v
  return undefined
}

/** Distributed is what the editor shows justified to the last line too. */
const blockAlign = (el: HTMLElement): EditParagraph['align'] | undefined => {
  const align = cssAlign(el.style.textAlign)
  return align === 'justify' && el.style.textAlignLast === 'justify' ? 'dist' : align
}

/** The switches of Paragraph > Asian Typography: the canvas breaks lines by them once the edit is committed */
const BREAK_SWITCHES = ['eaLnBrk', 'latinLnBrk', 'hangingPunct'] as const

/** Whether adjacent runs share source and format (mergeable losslessly). When both srcRun are undefined, merge newly typed text by format.
 * The mark is part of the format: a withheld run and its unmarked neighbour share srcRun and every
 * visual attribute, so without this term they would merge and the words would silently come back. */
function sameRunFormat(a: EditRun, b: EditRun): boolean {
  return (
    !a.equation &&
    !b.equation &&
    !a.equationXml &&
    !b.equationXml &&
    a.srcRun === b.srcRun &&
    a.srcPara === b.srcPara &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.baseline === b.baseline &&
    a.fontSize === b.fontSize &&
    a.fontFamily === b.fontFamily &&
    a.color === b.color &&
    JSON.stringify(a.colorScheme) === JSON.stringify(b.colorScheme) &&
    (a.highlight ?? null) === (b.highlight ?? null) &&
    a.cap === b.cap &&
    (a.letterSpacing || 0) === (b.letterSpacing || 0) &&
    a.kern === b.kern &&
    a.underlineStyle === b.underlineStyle &&
    a.underlineColor === b.underlineColor &&
    a.strikeStyle === b.strikeStyle &&
    a.baselinePct === b.baselinePct &&
    FACES.every((f) => a[f] === b[f]) &&
    a.lang === b.lang &&
    a.noProof === b.noProof &&
    a.field === b.field &&
    (a.redact ?? null) === (b.redact ?? null) &&
    (a.link ? encodeLinkTarget(a.link) : '') === (b.link ? encodeLinkTarget(b.link) : '')
  )
}

/** Merge adjacent same-source same-format runs: stitch fragments split by CJK per-char/latin per-word/execCommand
 * back into whole runs, keeping model run boundaries stable (required for the lossless in-place patch path on save). */
function mergeAdjacentRuns(runs: EditRun[]): EditRun[] {
  const out: EditRun[] = []
  for (const r of runs) {
    const last = out[out.length - 1]
    if (last && sameRunFormat(last, r)) last.text += r.text
    else out.push({ ...r })
  }
  return out
}

/** Split "\n" (soft breaks) inside run text into standalone sentinel runs: at the model/save layer a soft
 * break = a standalone "\n" run (maps to <a:br/>). Spans that are entirely "\n" (initially rendered sentinels) keep their srcRun as is. */
function splitSoftBreaks(runs: EditRun[]): EditRun[] {
  const out: EditRun[] = []
  for (const r of runs) {
    if (r.text === '\n' || !r.text.includes('\n')) {
      out.push(r)
      continue
    }
    r.text.split('\n').forEach((part, i) => {
      if (i > 0)
        out.push({
          text: '\n',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          baseline: 0,
          // the break ends a line of this run's text: it takes its size and language
          ...(r.srcRun != null ? { srcRun: r.srcRun } : {}),
          ...(r.srcPara != null ? { srcPara: r.srcPara } : {}),
        })
      if (part) out.push({ ...r, text: part })
    })
  }
  return out
}

/** Walk the contentEditable DOM → paragraph/run structure. <br>/<div> split paragraphs, span styles → run format,
 * div/root text-align → paragraph alignment (product of execCommand justify*).
 * data-src-para/data-src-run carry back source indexes (browser Enter splits divs copying data attributes,
 * so both halves inherit the same source).
 * bold/italic/underline are committed as explicit booleans (the DOM is the authoritative state), avoiding
 * the main process's ?? fallback inheriting wrongly.
 * norm = viewport scale × autofit fontScale: DOM font sizes are viewport px, divided by norm to model pt. */
export function extractParagraphs(root: HTMLElement, norm: number): EditParagraph[] {
  const paragraphs: EditParagraph[] = []
  let cur: EditRun[] = []
  const rootAlign = cssAlign(root.style.textAlign)
  let curAlign = rootAlign
  let curSrcPara: number | undefined
  let curLevel = 0
  let curFmt: Partial<EditParagraph> = {}
  // a blank paragraph the file gives no mark: what its text looks like is not known here
  let unmarked = false
  const pushPara = () => {
    paragraphs.push({
      runs: cur.length ? splitSoftBreaks(mergeAdjacentRuns(cur)) : [{ text: '' }],
      ...(curAlign ? { align: curAlign } : {}),
      level: curLevel,
      ...(curSrcPara != null ? { srcPara: curSrcPara } : {}),
      ...curFmt,
    })
    cur = []
  }

  const runOf = (text: string, inherited: Partial<EditRun>): EditRun => ({
    text,
    ...(inherited.bold || !unmarked ? { bold: !!inherited.bold } : {}),
    ...(inherited.italic || !unmarked ? { italic: !!inherited.italic } : {}),
    underline: !!inherited.underline,
    strike: !!inherited.strike,
    baseline: inherited.baseline ?? 0,
    ...(inherited.fontSize != null ? { fontSize: inherited.fontSize } : {}),
    ...(inherited.fontFamily ? { fontFamily: inherited.fontFamily } : {}),
    ...(inherited.color ? { color: inherited.color } : {}),
    ...(inherited.colorScheme ? { colorScheme: inherited.colorScheme } : {}),
    ...(inherited.highlight !== undefined ? { highlight: inherited.highlight } : {}),
    ...(inherited.cap ? { cap: inherited.cap } : {}),
    ...(inherited.letterSpacing != null ? { letterSpacing: inherited.letterSpacing } : {}),
    ...(inherited.kern != null ? { kern: inherited.kern } : {}),
    ...(inherited.lang ? { lang: inherited.lang } : {}),
    ...(inherited.noProof != null ? { noProof: inherited.noProof } : {}),
    ...(inherited.underline && inherited.underlineStyle
      ? { underlineStyle: inherited.underlineStyle }
      : {}),
    ...(inherited.underline && inherited.underlineColor != null
      ? { underlineColor: inherited.underlineColor }
      : {}),
    ...(inherited.strike && inherited.strikeStyle ? { strikeStyle: inherited.strikeStyle } : {}),
    ...(inherited.baselinePct != null ? { baselinePct: inherited.baselinePct } : {}),
    ...Object.fromEntries(FACES.flatMap((f) => (inherited[f] ? [[f, inherited[f]]] : []))),
    ...(inherited.field !== undefined ? { field: inherited.field } : {}),
    ...(inherited.equation ? { equation: inherited.equation } : {}),
    ...(inherited.equationXml ? { equationXml: inherited.equationXml } : {}),
    ...(inherited.srcRun != null ? { srcRun: inherited.srcRun } : {}),
    // a run Backspace brought here from the next paragraph counts in that one
    ...(inherited.srcPara != null && inherited.srcPara !== curSrcPara
      ? { srcPara: inherited.srcPara }
      : {}),
    // explicit null = not withheld (the DOM is authoritative here, exactly as for `link`):
    // absent would mean "keep whatever the model had", so a run whose mark the reader just
    // cleared in the editor could never actually lose it
    redact: inherited.redact ?? null,
    link: inherited.link ?? null, // explicit null = no link (the DOM is authoritative here)
  })

  const walk = (node: Node, inherited: Partial<EditRun>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (text) cur.push(runOf(text, inherited))
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.tagName === 'BR') {
      // Alone in its paragraph, it has the look of a blank one
      if (!cur.length && Object.keys(inherited).length) cur.push(runOf('', inherited))
      pushPara()
      return
    }
    const isBlock = el.tagName === 'DIV' || el.tagName === 'P'
    if (isBlock && cur.length) {
      // Some browsers use <div> for line breaks
      pushPara()
    }
    if (isBlock) {
      unmarked = !el.querySelector('[data-run-container]')
      curAlign = blockAlign(el) ?? rootAlign
      const sp = el.dataset ? parseInt(el.dataset.srcPara ?? '', 10) : NaN
      curSrcPara = Number.isNaN(sp) ? undefined : sp
      const lv = el.dataset ? parseInt(el.dataset.level ?? '0', 10) : 0
      curLevel = Number.isNaN(lv) ? 0 : lv
      curFmt = {}
      const ds = el.dataset
      if (
        ds?.bullet === 'char' ||
        ds?.bullet === 'number' ||
        ds?.bullet === 'blip' ||
        ds?.bullet === 'none'
      ) {
        curFmt.bullet = ds.bullet
        if (ds.bullet === 'char' && ds.bulletChar) {
          curFmt.bulletChar = ds.bulletChar
          if (ds.bulletFont) curFmt.bulletFont = ds.bulletFont
        }
        if (ds.bullet === 'number') {
          if (ds.numType) curFmt.numType = ds.numType
          const sa = parseInt(ds.startAt ?? '', 10)
          if (!Number.isNaN(sa)) curFmt.startAt = sa
        }
        if (ds.bullet === 'blip' && ds.bulletImgSrc && ds.bulletImgExt) {
          const comma = ds.bulletImgSrc.indexOf(',')
          curFmt.bulletImage = { base64: ds.bulletImgSrc.slice(comma + 1), ext: ds.bulletImgExt }
        }
      }
      const num = (v: string | undefined) => {
        const n = parseFloat(v ?? '')
        return Number.isNaN(n) ? undefined : n
      }
      const ls = num(ds?.lineSpacingPct)
      if (ls != null) curFmt.lineSpacingPct = ls
      const lp = num(ds?.lineSpacingPt)
      if (lp != null) curFmt.lineSpacingPt = lp
      const ml = num(ds?.marLEmu)
      if (ml != null) curFmt.marLEmu = ml
      const ind = num(ds?.indentEmu)
      if (ind != null) curFmt.indentEmu = ind
      const sb = num(ds?.spaceBeforePt)
      if (sb != null) curFmt.spaceBeforePt = sb
      const sa = num(ds?.spaceAfterPt)
      if (sa != null) curFmt.spaceAfterPt = sa
      if (ds?.rtl === '1' || ds?.rtl === '0') curFmt.rtl = ds.rtl === '1'
      for (const k of BREAK_SWITCHES)
        if (ds?.[k] === '1' || ds?.[k] === '0') curFmt[k] = ds[k] === '1'
    }
    const style = el.style
    const cs = window.getComputedStyle(el)
    const next: Partial<EditRun> = { ...inherited }
    const sr = el.dataset ? parseInt(el.dataset.srcRun ?? '', 10) : NaN
    if (!Number.isNaN(sr)) {
      next.srcRun = sr
      const from = parseInt(el.dataset.runPara ?? '', 10)
      if (!Number.isNaN(from)) next.srcPara = from
    }
    // The withholding mark rides on the run span, read back off the element the same way
    // bold/colour/underline are. Inherited like them, so a wrapper inside a run container
    // (what applySelectionRedaction creates) marks the text under it without touching srcRun.
    if (el.dataset?.fieldText) next.field = null
    const redactLabel = el.dataset?.redact
    if (redactLabel) next.redact = redactLabel
    if (el.tagName === 'A') {
      const link = decodeLinkTarget(el.getAttribute('href'))
      if (link) next.link = link
    }
    if (
      style.fontWeight === 'bold' ||
      cs.fontWeight === '700' ||
      el.tagName === 'B' ||
      el.tagName === 'STRONG'
    )
      next.bold = true
    if (style.fontStyle === 'italic' || el.tagName === 'I' || el.tagName === 'EM')
      next.italic = true
    if ((style.textDecoration || cs.textDecorationLine).includes('underline') || el.tagName === 'U')
      next.underline = true
    if (
      (style.textDecoration || cs.textDecorationLine).includes('line-through') ||
      el.tagName === 'S' ||
      el.tagName === 'STRIKE' ||
      el.tagName === 'DEL'
    )
      next.strike = true
    // Marks the Font dialog sets are read off their attributes, never off how they are shown
    const ds = el.dataset
    if (ds?.cap === 'none' || ds?.cap === 'small' || ds?.cap === 'all') next.cap = ds.cap
    if (ds?.spc != null && Number.isFinite(Number(ds.spc))) next.letterSpacing = Number(ds.spc)
    if (ds?.kern != null && Number.isFinite(Number(ds.kern))) next.kern = Number(ds.kern)
    if (ds?.uStyle) next.underlineStyle = ds.uStyle
    if (ds?.uColor != null) next.underlineColor = ds.uColor
    if (ds?.strikeStyle === 'sngStrike' || ds?.strikeStyle === 'dblStrike')
      next.strikeStyle = ds.strikeStyle
    for (const slot of FACES) if (ds?.[slot]) next[slot] = ds[slot]
    if (ds?.lang) next.lang = ds.lang
    if (ds?.noProof === '1' || ds?.noProof === '0') next.noProof = ds.noProof === '1'
    const offset = ds?.baseline != null ? Number(ds.baseline) : NaN
    if (Number.isFinite(offset)) {
      next.baselinePct = offset
      next.baseline = offset
    }
    // Super/subscript: <sub>/<sup> (execCommand product) or vertical-align (for initial DOM restoration)
    const script =
      el.tagName === 'SUP' || style.verticalAlign === 'super'
        ? 30
        : el.tagName === 'SUB' || style.verticalAlign === 'sub'
          ? -25
          : 0
    if (script) {
      next.baseline = script
      // toggled after the offset was set: the offset no longer stands
      if (Number.isNaN(offset)) delete next.baselinePct
    }
    if (style.color) next.color = rgbToHex(style.color)
    // the link to the theme holds as long as the text shows the shade it was picked as
    const pick = el.dataset?.colorScheme
    if (pick != null) {
      const { hex, ...theme } = JSON.parse(pick) as ThemeColorPick & { hex: string }
      if (next.color?.toUpperCase() === hex)
        next.colorScheme = theme as NonNullable<EditRun['colorScheme']>
      else delete next.colorScheme
    } else if (style.color) delete next.colorScheme
    // Highlight (populate's run background or hiliteColor's product); transparent = removed
    if (style.backgroundColor) {
      next.highlight = /^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/i.test(style.backgroundColor)
        ? null
        : (rgbToHex(style.backgroundColor) ?? next.highlight)
    }
    // As shown, a run whose weight was drawn other than its own has it still
    const srcBold = el.dataset?.srcBold
    if (srcBold && !!next.bold !== (srcBold === '1')) next.bold = srcBold === '1'
    if (style.fontSize) {
      const px = parseFloat(style.fontSize)
      if (el.dataset?.shownSize !== style.fontSize) {
        if (!Number.isNaN(px)) next.fontSize = pxToPt(px, norm)
      } else if (el.dataset.sized !== undefined) next.fontSize = Number(el.dataset.sizePt)
      else delete next.fontSize
    }
    if (style.fontFamily) {
      const fam = firstFontFamily(style.fontFamily)
      if (fam && fam.toLowerCase() !== el.dataset?.shownFace?.toLowerCase()) {
        const orig = el.dataset?.font
        const baked = el.dataset?.displayFont
        if (baked && baked.toLowerCase() === fam.toLowerCase()) {
          // Display font unchanged since populate: commit the model's original name; a run without
          // an explicit model font commits none (the layout's Arial default / missing-font
          // substitution baked into the DOM is not a user change)
          if (orig) next.fontFamily = orig
          else delete next.fontFamily
        } else if (
          orig &&
          firstFontFamily(displayFontFamily(orig)).toLowerCase() === fam.toLowerCase()
        ) {
          next.fontFamily = orig
        } else {
          Object.assign(next, facesOf(fam))
        }
      }
    }
    const equation = el.dataset?.equation
    if (equation != null) {
      // the run's own text, untouched: that is what keeps its OMML on commit; a formula
      // typed since is the equation it becomes
      const latex = el.dataset.latex
      const omml = el.dataset.omml
      walk(
        document.createTextNode(equation),
        latex ? { ...next, equation: latex } : omml ? { ...next, equationXml: omml } : next,
      )
      // a paste can land inside the unit it was made beside: what it brought is an
      // equation of its own, after this one
      for (const inner of el.querySelectorAll<HTMLElement>('[data-equation]')) {
        if (inner.parentElement?.closest('[data-equation]') === el) walk(inner, inherited)
      }
      return
    }
    const fieldType = el.dataset?.field
    if (fieldType) {
      // one run whatever a format command split it into: the field is kept or dropped whole
      const at = cur.length
      for (const child of Array.from(el.childNodes)) walk(child, next)
      const parts = cur.splice(at)
      if (parts.length)
        cur.push({
          ...parts[0]!,
          text: parts.map((r) => r.text).join(''),
          field: fieldType,
          ...(el.dataset.fieldId ? { fieldId: el.dataset.fieldId } : {}),
        })
      return
    }
    for (const child of Array.from(el.childNodes)) walk(child, next)
    if (isBlock) {
      // Block end = paragraph end (alignment/source paragraph doesn't leak into following siblings)
      if (cur.length) pushPara()
      unmarked = false
      curAlign = rootAlign
      curLevel = 0
      curSrcPara = undefined
      curFmt = {}
    }
  }

  for (const child of Array.from(root.childNodes)) walk(child, {})
  if (cur.length || !paragraphs.length) pushPara()
  // A line break the browser leaves at the end is no paragraph; blank ones of the text stay
  while (paragraphs.length > 1) {
    const last = paragraphs[paragraphs.length - 1]!
    if (last.srcPara != null || last.runs.some((r) => r.text)) break
    paragraphs.pop()
  }
  return paragraphs
}

/**
 * Selection handoff for ribbon controls that must take real focus (font size input, native color
 * picker): save the editor's Range before focus leaves, restore it (re-focusing the
 * editor) right before applying, so the command hits the original selection instead of element-level.
 */
let savedSel: { root: HTMLElement; range: Range } | null = null

/** The steps of the text being edited */
let openHistory: EditHistory | null = null

/**
 * Undo (-1) or redo (1) in the text being edited; null when the caret is not in it. False when it is
 * as it was opened and has no more steps that way: those of the deck go on from there, as in PowerPoint.
 */
export function stepEditHistory(by: -1 | 1): boolean | null {
  if (!openHistory || focusedElement() !== openHistory.root) return null
  const stepped = openHistory.step(by)
  saveEditSelection()
  return stepped || !openHistory.untouched
}

/** A field of the ribbon that has the focus gives it back to the text being edited, if one is. */
export function returnToText(): HTMLElement | null {
  const editable = () => {
    const el = focusedElement()
    return el?.isContentEditable ? el : null
  }
  return editable() ?? (restoreEditSelection() ? editable() : null)
}

/** Every change of character format goes through this: with no text selected see caret-format.ts. */
export function formatAtCaret(change: () => void): void {
  const root = returnToText()
  if (!root) return change()
  giveFormat(root, change)
  saveEditSelection()
}

/** What the browser calls the changes of text it makes by itself */
const EDITS = /^(?:insert|delete)/

/** What the browser calls the formats that have keys of its own */
const KEY_FORMATS: Record<string, string> = {
  formatBold: 'bold',
  formatItalic: 'italic',
  formatUnderline: 'underline',
}

/** Turns bold, italic… over; a word that has it in part goes by the letter before the caret. */
export function toggleFormat(command: string): void {
  returnToText()
  const on = document.queryCommandState(command)
  formatAtCaret(() => {
    document.execCommand(command)
    if (document.queryCommandState(command) === on) document.execCommand(command)
  })
}

export function saveEditSelection(): void {
  const root = focusedElement()
  const sel = window.getSelection()
  if (!root?.isContentEditable || !sel?.rangeCount) return
  savedSel = { root, range: sel.getRangeAt(0).cloneRange() }
}

export function restoreEditSelection(): boolean {
  if (!savedSel?.root.isConnected) return false
  savedSel.root.focus()
  const sel = window.getSelection()
  if (!sel) return false
  sel.removeAllRanges()
  sel.addRange(savedSel.range)
  return true
}

/** Types `text` at the saved selection and saves the caret after it, for the next insert. */
export function insertAtEditSelection(text: string): boolean {
  if (!restoreEditSelection()) return false
  document.execCommand('insertText', false, text)
  saveEditSelection()
  return true
}

/** Nearest <a href> wrapping a node (bounded by the contentEditable root). */
function linkAround(node: Node | null): HTMLAnchorElement | null {
  const el = node instanceof HTMLElement ? node : node?.parentElement
  const a = el?.closest('a[href]')
  return a instanceof HTMLAnchorElement && el?.closest('[contenteditable="true"]') ? a : null
}

/**
 * The editor selection's current hyperlink (nearest <a> around the selection start; the saved
 * ribbon-handoff selection is consulted when focus already left the editor). For dialog echo-back.
 */
export function selectionLink(): LinkTargetOp | null {
  const sel = window.getSelection()
  const node = sel?.rangeCount ? sel.getRangeAt(0).startContainer : savedSel?.range.startContainer
  const a = linkAround(node ?? null)
  return a ? decodeLinkTarget(a.getAttribute('href')) : null
}

/**
 * Set/clear a hyperlink on the editor selection (restoring the saved selection first — the link
 * dialog took focus). A collapsed caret inside an existing link expands to the whole link, matching
 * PowerPoint. Returns false when there is no usable selection to apply to.
 */
export function applySelectionLink(target: LinkTargetOp | null): boolean {
  if (!restoreEditSelection()) return false
  const sel = window.getSelection()
  if (!sel?.rangeCount) return false
  const range = sel.getRangeAt(0)
  if (range.collapsed) {
    const a = linkAround(range.startContainer)
    if (!a) return false
    range.selectNodeContents(a)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  if (target) document.execCommand('createLink', false, encodeLinkTarget(target))
  else document.execCommand('unlink')
  return true
}

// ── Withholding a selection from the model ────────────────────────────────
//
// The mark is not an op of its own on this side: a text element has no runs
// the op surface can address, so the span is marked in the editor DOM and the
// overlay's ordinary commit carries it (EditRun.redact → slides:edit-text →
// applyEditParagraphs). That is also why the commit is left to the existing
// handler — pressing away from the editor is what has always saved an edit.
//
// Two things must hold together, or the mark silently does nothing:
//   - the words stay. A mark is a label over the reader's own text, never a
//     replacement for it, so nothing here removes or rewrites a character.
//   - the run is underlined. The engine rewrites `u` from the model on save, so
//     a mark that went in without an underline would reopen invisible.

/** Nearest element carrying the withholding mark around a node (bounded by the editor root). */
function redactAround(node: Node | null): HTMLElement | null {
  const el = node instanceof HTMLElement ? node : node?.parentElement
  const holder = el?.closest('[data-redact]')
  const root = el?.closest('[contenteditable="true"]')
  return holder instanceof HTMLElement && root?.contains(holder) ? holder : null
}

/**
 * The label the editor selection is already withheld under, or null when it is not
 * withheld (nearest marked span at the selection start; the saved ribbon-handoff
 * selection is consulted when focus has already left the editor). For echo-back, and
 * so the menu item can offer to stop withholding instead of asking again.
 */
export function selectionRedaction(): string | null {
  const sel = window.getSelection()
  const node = sel?.rangeCount ? sel.getRangeAt(0).startContainer : savedSel?.range.startContainer
  return redactAround(node ?? null)?.dataset.redact ?? null
}

/** The editor root a range lives in, or null when it is not inside one. */
function editorRootOf(range: Range): HTMLElement | null {
  const startEl =
    range.startContainer instanceof HTMLElement
      ? range.startContainer
      : range.startContainer.parentElement
  return startEl?.closest('[contenteditable="true"]') ?? null
}

/**
 * Wrap the selected characters in a span carrying the label. The wrapper goes
 * *inside* whatever run container already held the text, so `srcRun` still traces
 * back to the model run and a selection covering a whole run produces one run, not
 * two. Only a selection that lands mid-run splits a text node, and that split is the
 * same one a partial bold already makes.
 */
function markRange(range: Range, label: string): boolean {
  return (
    wrapRangeText(range, (span) => {
      span.dataset.redact = label
      span.style.textDecoration = 'underline'
    }).length > 0
  )
}

/** Wrap each stretch of text the range covers in a span of its own, innermost, and hand it to `dress`. */
function wrapRangeText(range: Range, dress: (span: HTMLElement) => void): HTMLElement[] {
  const root = editorRootOf(range)
  const spans = root ? wrapRange(range, root) : []
  spans.forEach(dress)
  return spans
}

/** The spans, in the order of the text; `breaks`: around what holds a blank line open too. */
function wrapRange(range: Range, root: HTMLElement, breaks = false): HTMLElement[] {
  // Collected before any mutation: splitting a text node invalidates a live walker, and the range
  const found: Array<[node: Node, from: number, to: number]> = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!(n instanceof Text ? n.data : breaks && n.nodeName === 'BR')) continue
    if (!range.intersectsNode(n)) continue
    const from = n === range.startContainer ? range.startOffset : 0
    const to = n === range.endContainer ? range.endOffset : (n as Text).length
    if (to === undefined || to > from) found.push([n, from, to])
  }
  return found.map(([node, from, to]) => {
    let target = node
    if (node instanceof Text) {
      // Split the tail off first, then the head: the surviving node is exactly [from, to)
      if (to < node.data.length) node.splitText(to)
      if (from > 0) target = node.splitText(from)
    }
    const span = document.createElement('span')
    target.parentNode?.insertBefore(span, target)
    span.appendChild(target)
    return span
  })
}

const CSS_UNDERLINE: Record<string, string> = {
  dbl: 'double',
  wavy: 'wavy',
  wavyHeavy: 'wavy',
  wavyDbl: 'wavy',
  dotted: 'dotted',
  dottedHeavy: 'dotted',
  dash: 'dashed',
  dashHeavy: 'dashed',
  dashLong: 'dashed',
  dashLongHeavy: 'dashed',
  dotDash: 'dashed',
  dotDashHeavy: 'dashed',
  dotDotDash: 'dashed',
  dotDotDashHeavy: 'dashed',
}

/** The nearest CSS line for an underline style (a:rPr u) and colour ('' = the text's own). */
function styleUnderline(el: HTMLElement, style: string, color: string): void {
  if (style !== 'sng') el.dataset.uStyle = style
  el.style.textDecorationStyle = CSS_UNDERLINE[style] ?? 'solid'
  el.style.textDecorationThickness = /heavy/i.test(style) ? '0.13em' : ''
  if (color) {
    el.dataset.uColor = color
    el.style.textDecorationColor = normalizeCss(color)
  }
}

function styleCap(el: HTMLElement, cap: 'none' | 'small' | 'all'): void {
  el.dataset.cap = cap
  el.style.fontVariantCaps = cap === 'small' ? 'small-caps' : 'normal'
  el.style.textTransform = cap === 'all' ? 'uppercase' : 'none'
}

let autocorrecting = false

/** The caret, the paragraph it is in and the text before it there; null with something selected. */
function caretParagraph(
  root: HTMLElement,
): { sel: Selection; caret: Range; para: HTMLElement; before: string } | null {
  const sel = window.getSelection()
  const caret = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!sel || !caret?.collapsed || !root.contains(caret.startContainer)) return null
  const para = Array.from(root.children).find((el) => el.contains(caret.startContainer))
  if (!(para instanceof HTMLElement)) return null
  const upTo = document.createRange()
  upTo.selectNodeContents(para)
  upTo.setEnd(caret.startContainer, caret.startOffset)
  return { sel, caret, para, before: upTo.toString().replaceAll(MARK, '') }
}

/**
 * AutoCorrect Options…: a character that completes a correction is typed, and then what it corrects
 * is, so a step back leaves the text as it was typed. False leaves the keystroke to the editor.
 * `ends`: the paragraph is being left, which completes what a space would, and types none.
 */
function autocorrectTyped(root: HTMLElement, typed: string, ends = false): boolean {
  const caret = caretParagraph(root)
  if (!caret) return false
  const { sel, para, before } = caret
  const edit = autocorrectEdit(before, typed, autocorrectPrefs(), replaceEntries())
  if (!edit || (edit.link && linkAround(sel.anchorNode))) return false
  const covered = edit.link?.length ?? edit.raise ?? edit.remove
  const at = [...root.children].indexOf(para)
  const end = before.length
  const select = (from: number, to: number) =>
    selectPoints(root, { para: at, at: from }, { para: at, at: to })
  // a field or an equation is not text that was typed
  select(end - covered, end)
  const picked = sel.rangeCount ? sel.getRangeAt(0).cloneContents() : null
  select(end, end)
  if (picked?.querySelector('[data-field],[data-equation]')) return false
  autocorrecting = true
  try {
    if (!ends) {
      document.execCommand('insertText', false, typed)
      openHistory?.take('insertText')
    }
    const after = end + (ends ? 0 : typed.length)
    if (edit.link || edit.raise) {
      select(end - covered, end)
      if (edit.link)
        document.execCommand(
          'createLink',
          false,
          encodeLinkTarget({ kind: 'url', url: edit.link.url }),
        )
      else document.execCommand('superscript')
      select(after, after)
      // the paragraph that Enter makes next is not to go on raised
      if (edit.raise && document.queryCommandState('superscript'))
        document.execCommand('superscript')
    } else {
      select(end - covered, after)
      document.execCommand('insertText', false, ends ? edit.insert.slice(0, -1) : edit.insert)
    }
  } finally {
    autocorrecting = false
  }
  return true
}

/**
 * Enter in the text: what is before the caret is corrected as a space would, and a paragraph that
 * starts with a list marker becomes a list (see auto-list.ts). True when the new paragraph is made
 * here; a step back from the list leaves it, and the marker.
 */
function enterTyped(root: HTMLElement): boolean {
  autocorrectTyped(root, ' ', true)
  const caret = autocorrectPrefs().autoLists ? caretParagraph(root) : null
  if (!caret || listKind(caret.para) !== 'none') return false
  const { para, before } = caret
  const marker = typedListMarker(para.textContent ?? '')
  if (!marker || before.length <= marker.length) return false
  const place = { para: [...root.children].indexOf(para), at: 0 }
  const typed = document.createRange()
  typed.setStart(...placeOf(root, place, true))
  typed.setEnd(...placeOf(root, { ...place, at: marker.length }))
  if (typed.cloneContents().querySelector('[data-field],[data-equation]')) return false
  autocorrecting = true
  try {
    document.execCommand('insertParagraph')
  } finally {
    autocorrecting = false
  }
  openHistory?.take('insertParagraph')
  typed.deleteContents()
  for (const item of [para, para.nextElementSibling]) {
    if (!(item instanceof HTMLElement)) continue
    item.dataset.bullet = marker.bullet
    if (marker.bulletChar) item.dataset.bulletChar = marker.bulletChar
    if (marker.bulletFont) item.dataset.bulletFont = marker.bulletFont
    if (marker.numType) item.dataset.numType = marker.numType
    refreshEditorBullet(item, root)
  }
  return true
}

/** The marks selectionMarkup leaves in what is copied out of this editor, in any window of the app */
const OWN_COPY = /<[^>]+ data-(?:run-container|src-run|src-para|typed)\b/

const plainParagraphs = (text: string): Pick<PastedHtml, 'paragraphs' | 'whole'> => ({
  paragraphs: text
    .trimEnd()
    .split(/\r\n?|\n/)
    .map((line) => ({ runs: [{ text: line }] })),
  whole: false,
})

/** Puts in what another program copied, in one step of the history */
function pasteOutside(root: HTMLElement, content: Pick<PastedHtml, 'paragraphs' | 'whole'>): void {
  leaveMark()
  releaseFragmentsAtEdit(root)
  autocorrecting = true
  try {
    pasteIntoText(root, content, (block) => refreshEditorBullet(block, root))
  } finally {
    autocorrecting = false
  }
  adoptTextBesideFields(root)
  openHistory?.take('insertFromPaste')
}

/** Takes the bullet of a paragraph off, as an edit of the text it stands before. */
function dropBullet(para: HTMLElement, root: HTMLElement): void {
  para.dataset.bullet = 'none'
  for (const key of ['bulletChar', 'bulletFont', 'numType', 'startAt'] as const)
    delete para.dataset[key]
  refreshEditorBullet(para, root)
  // the numbers below count anew
  for (let el = para.nextElementSibling; el; el = el.nextElementSibling)
    if (el instanceof HTMLElement && listKind(el) === 'number' && el.dataset.bulletText != null)
      refreshEditorBullet(el, root)
}

/** Backspace at the start of a list item takes its bullet first, and only then the line break before it. */
function takeBulletAtCaret(root: HTMLElement): boolean {
  const at = caretParagraph(root)
  if (!at || at.before || listKind(at.para) === 'none') return false
  // an equation or a picture before the caret has no text
  const { startContainer: node, startOffset } = at.caret
  if (startOffset && node.childNodes[startOffset - 1]?.nodeName !== 'BR') return false
  dropBullet(at.para, root)
  return true
}

/**
 * The proofing language and the no-proofing flag. The language stays a data attribute: a real
 * `lang` would also change which fallback face draws East Asian text in the editor.
 */
function styleProofing(el: HTMLElement, lang: string | undefined, noProof: boolean | undefined) {
  if (lang) el.dataset.lang = lang
  if (noProof !== undefined) {
    el.dataset.noProof = noProof ? '1' : '0'
    el.spellcheck = !noProof
  }
}

/** What the Font dialog sets on a selection beyond what execCommand can: see EditRun. */
export interface RunMarks {
  cap?: 'none' | 'small' | 'all'
  letterSpacingPt?: number
  /** kerning threshold in points (0 = off) */
  kernPt?: number
  /** a:rPr u value; the selection's own underline is taken off first by the caller */
  underlineStyle?: string
  /** '' = the text's own colour */
  underlineColor?: string
  strikeStyle?: 'sngStrike' | 'dblStrike'
  baselinePct?: number
  latinFont?: string
  eaFont?: string
  csFont?: string
  /** Tools > Set Proofing Language… */
  lang?: string
  noProof?: boolean
}

/** The faces a stretch of text can be given one by one, as `data-` attributes and as fields of a run */
const FACES = ['latinFont', 'eaFont', 'csFont'] as const
/** The faces the run has as the slide shows it: for the ribbon and the Font dialog, never read back */
const RUN_FACE = { latinFont: 'latinFace', eaFont: 'eaFace' } as const

/**
 * Show a face on the East Asian text of `span`, or on the rest of it. It says nothing of the file:
 * the face a run is given is the attribute the span has, and this is never read back.
 */
function showFace(span: HTMLElement, family: string, eastAsian: boolean): void {
  const parts: Array<{ text: string; shown: boolean }> = []
  for (const ch of span.textContent ?? '') {
    const last = parts.at(-1)
    const shown = ch.trim() || !last ? isEastAsian(ch) === eastAsian : last.shown
    if (last?.shown === shown) last.text += ch
    else parts.push({ text: ch, shown })
  }
  const face = displayFontFamily(family)
  const dress = (el: HTMLElement) => {
    el.style.fontFamily = face
    el.dataset.shownFace = firstFontFamily(face)
    return el
  }
  if (parts.length === 1 && parts[0]!.shown) dress(span)
  if (parts.length < 2) return
  span.replaceChildren(
    ...parts.map(({ text, shown }) =>
      shown ? dress(Object.assign(document.createElement('span'), { textContent: text })) : text,
    ),
  )
}

/**
 * The font text of the editor is shown in, by the name the file has for it: what draws it may be a
 * stand-in (Arial for DengXian).
 */
export function shownFace(el: HTMLElement): string {
  let styled: HTMLElement | null = el
  // a face given to the text of the other script says nothing of this one's
  while (styled && (!styled.style.fontFamily || styled.dataset.shownFace))
    styled = styled.parentElement
  const shown = firstFontFamily(styled?.style.fontFamily ?? '')
  const at = el.closest<HTMLElement>('[data-display-font]')?.dataset
  if (at?.displayFont?.toLowerCase() !== shown.toLowerCase()) return shown
  const run = el.closest<HTMLElement>('[data-run-container]')?.dataset
  return (isEastAsian(el.textContent) ? run?.eaFace : run?.latinFace) || at.font || shown
}

const markAround = (node: Node | null, key: string, root: HTMLElement): string | undefined => {
  for (let el = node instanceof HTMLElement ? node : node?.parentElement; el && el !== root;)
    if (el.dataset[key] != null) return el.dataset[key]
    else el = el.parentElement
  return undefined
}

/** The offset a stretch of text stands at: a stated one, else what a plain super/subscript shows as. */
function baselineAround(node: Node | null, root: HTMLElement): number {
  for (let el = node instanceof HTMLElement ? node : node?.parentElement; el && el !== root;) {
    if (el.dataset.baseline != null) return Number(el.dataset.baseline) || 0
    if (el.tagName === 'SUP' || el.style.verticalAlign === 'super') return 30
    if (el.tagName === 'SUB' || el.style.verticalAlign === 'sub') return -25
    el = el.parentElement
  }
  return 0
}

function selectedTexts(): { root: HTMLElement; range: Range; texts: Node[] } | null {
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : savedSel?.range
  const root = range && editorRootOf(range)
  if (!range || !root) return null
  if (range.collapsed) return { root, range, texts: [textBeside(range)] }
  const texts: Node[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!(n as Text).data.length || !range.intersectsNode(n)) continue
    if (n === range.startContainer && range.startOffset >= (n as Text).data.length) continue
    if (n === range.endContainer && range.endOffset === 0) continue
    texts.push(n)
  }
  return { root, range, texts: texts.length ? texts : [textBeside(range)] }
}

/** What the caret, or the start of a range without text, stands at: what is before it, else after it */
function textBeside({ startContainer: at, startOffset: offset }: Range): Node {
  const before = at.childNodes[offset - 1]
  let n = before ?? at.childNodes[offset] ?? at
  while (n.firstChild) n = (before ? n.lastChild : n.firstChild)!
  return n
}

/** The face of the Latin and of the East Asian text among `texts`: null when it differs, '' when it is not known. */
function faces(texts: Node[], root: HTMLElement): Record<(typeof FACES)[number], string | null> {
  const face = (slot: 'latinFont' | 'eaFont') => {
    const own = texts.filter(
      (n) => n.textContent?.trim() && isEastAsian(n.textContent) === (slot === 'eaFont'),
    )
    const found = own.length
      ? own.map((n) => markAround(n, slot, root) ?? shownFace(n.parentElement ?? root))
      : texts.map((n) => markAround(n, slot, root) ?? markAround(n, RUN_FACE[slot], root) ?? '')
    return found.every((f) => f === found[0]) ? found[0]! : null
  }
  return { latinFont: face('latinFont'), eaFont: face('eaFont'), csFont: '' }
}

/** What the font box and the size box show of the text selected in the editor or at its caret, as fontStatusOf does. */
export function selectionFont(): FontStatus | null {
  const found = selectedTexts()
  if (!found) return null
  const { root, texts } = found
  const words = texts.filter((n) => n.textContent?.trim())
  const { latinFont, eaFont } = faces(texts, root)
  const eastAsian = words.length && words.every((n) => isEastAsian(n.textContent))
  return {
    family: (eastAsian ? eaFont : latinFont) ?? '',
    ...sizeStatusOf(
      texts.map((n) => sizeShown(n instanceof HTMLElement ? n : (n.parentElement ?? root), root)),
    ),
  }
}

/** The marks the editor selection stands at; a key the selection differs in is null. */
export function selectionRunMarks():
  | {
      [K in keyof RunMarks]-?: NonNullable<RunMarks[K]> | null
    }
  | null {
  const found = selectedTexts()
  if (!found) return null
  const { root, texts } = found
  const shared = <T,>(read: (n: Node) => T): T | null => {
    const first = read(texts[0]!)
    return texts.every((n) => read(n) === first) ? first : null
  }
  return {
    cap: shared((n) => (markAround(n, 'cap', root) ?? 'none') as 'none' | 'small' | 'all'),
    letterSpacingPt: shared((n) => Number(markAround(n, 'spc', root)) || 0),
    // -1: the text states no threshold of its own
    kernPt: shared((n) => Number(markAround(n, 'kern', root) ?? -1)),
    underlineStyle: shared((n) => markAround(n, 'uStyle', root) ?? 'sng'),
    underlineColor: shared((n) => markAround(n, 'uColor', root) ?? ''),
    strikeStyle: shared(
      (n) => (markAround(n, 'strikeStyle', root) ?? 'sngStrike') as 'sngStrike' | 'dblStrike',
    ),
    baselinePct: shared((n) => baselineAround(n, root)),
    ...faces(texts, root),
    lang: shared((n) => markAround(n, 'lang', root) ?? ''),
    noProof: shared((n) => markAround(n, 'noProof', root) === '1'),
  }
}

/**
 * The model paragraphs the editor selection (or caret) is in, by index; null when there is no
 * selection or one of them is not traced to a model paragraph.
 */
export function selectionSourceParagraphs(): number[] | null {
  const sel = window.getSelection()
  const live = sel?.rangeCount ? sel.getRangeAt(0) : null
  const range = live && editorRootOf(live) ? live : savedSel?.range
  const root = range && editorRootOf(range)
  if (!range || !root) return null
  const found = new Set<number>()
  for (const el of Array.from(root.children)) {
    if (!(el instanceof HTMLElement) || el.tagName !== 'DIV' || !range.intersectsNode(el)) continue
    const at = parseInt(el.dataset.srcPara ?? '', 10)
    if (Number.isNaN(at)) return null
    found.add(at)
  }
  return found.size ? [...found] : null
}

/**
 * Set marks on the editor selection (already restored by the caller). Each kind of mark gets a
 * span of its own around the text, so a later change of one replaces only that one; extraction
 * reads the attributes back.
 */
export function applySelectionRunMarks(marks: RunMarks): boolean {
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  const root = range && editorRootOf(range)
  if (!range || !root || range.collapsed) return false
  const norm = parseFloat(root.dataset.norm ?? '') || 1
  const release = (span: HTMLElement) => releaseFragment(span.closest('[data-layout-fragment]'))
  let hit = false
  const each = (dress: (span: HTMLElement) => void) => {
    const spans = wrapRangeText(range, dress)
    if (!spans.length) return
    spans.forEach(release)
    hit = true
    // moving a whole text node into its span collapses the range past it
    range.setStartBefore(spans[0]!)
    range.setEndAfter(spans[spans.length - 1]!)
  }
  if (marks.cap) each((span) => styleCap(span, marks.cap!))
  if (marks.letterSpacingPt !== undefined) {
    each((span) => {
      span.dataset.spc = String(marks.letterSpacingPt)
      span.style.letterSpacing = `${(marks.letterSpacingPt! * 96 * norm) / 72}px`
    })
  }
  if (marks.kernPt !== undefined) each((span) => (span.dataset.kern = String(marks.kernPt)))
  if (marks.baselinePct !== undefined) {
    const pct = marks.baselinePct
    const spans: HTMLElement[] = []
    each((span) => spans.push(span))
    for (const span of spans) {
      const before = baselineAround(span.parentElement, root)
      span.dataset.baseline = String(pct)
      span.style.verticalAlign = pct > 0 ? 'super' : pct < 0 ? 'sub' : 'baseline'
      // the size a super/subscript shows at comes from the stylesheet, so it is never read back
      if (!before !== !pct) span.dataset.scriptShift = pct ? 'down' : 'up'
    }
  }
  if (marks.underlineStyle !== undefined || marks.underlineColor !== undefined) {
    each((span) => {
      if (marks.underlineStyle !== undefined) span.style.textDecoration = 'underline'
      styleUnderline(
        span,
        marks.underlineStyle ?? markAround(span.parentElement, 'uStyle', root) ?? 'sng',
        marks.underlineColor ?? '',
      )
      if (marks.underlineStyle !== undefined) span.dataset.uStyle = marks.underlineStyle
      if (marks.underlineColor !== undefined) span.dataset.uColor = marks.underlineColor
    })
  }
  if (marks.strikeStyle) {
    each((span) => {
      span.dataset.strikeStyle = marks.strikeStyle
      span.style.textDecoration = 'line-through'
      span.style.textDecorationStyle = marks.strikeStyle === 'dblStrike' ? 'double' : 'solid'
    })
  }
  if (marks.lang || marks.noProof !== undefined) {
    each((span) => styleProofing(span, marks.lang, marks.noProof))
  }
  for (const slot of FACES) {
    const family = marks[slot]
    if (!family) continue
    each((span) => {
      span.dataset[slot] = family
      // complex-script text is drawn with the Latin face until it is committed
      if (slot !== 'csFont') showFace(span, family, slot === 'eaFont')
    })
  }
  if (hit) saveEditSelection()
  return hit
}

/** Says of the selection, just given the color `hex`, which color of the theme it is. */
export function markSelectionColorScheme(hex: string, theme: ThemeColorPick): void {
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!range || range.collapsed) return
  const tag = JSON.stringify({ ...theme, hex: hex.toUpperCase() })
  const spans = wrapRangeText(range, (span) => (span.dataset.colorScheme = tag))
  if (!spans.length) return
  spans.forEach((span) => releaseFragment(span.closest('[data-layout-fragment]')))
  range.setStartBefore(spans[0]!)
  range.setEndAfter(spans[spans.length - 1]!)
  saveEditSelection()
}

/**
 * Stop withholding everything the selection covers. A span this session created is
 * unwrapped, taking its underline with it; a run container the editor itself populated
 * keeps its trace and loses just the mark and the underline the mark forced.
 */
function unmarkRange(range: Range): boolean {
  const root = editorRootOf(range)
  if (!root) return false
  const marked = Array.from(root.querySelectorAll<HTMLElement>('[data-redact]'))
  let hit = false
  for (const el of marked) {
    if (!range.intersectsNode(el)) continue
    hit = true
    if (el.dataset.runContainer === 'true') {
      delete el.dataset.redact
      const rest = (el.style.textDecoration || '')
        .split(/\s+/)
        .filter((token) => token && token !== 'underline')
      el.style.textDecoration = rest.join(' ')
      continue
    }
    const parent = el.parentNode
    if (!parent) continue
    while (el.firstChild) parent.insertBefore(el.firstChild, el)
    parent.removeChild(el)
  }
  return hit
}

/**
 * Withhold (or stop withholding) the editor selection, restoring the saved selection
 * first — the dialog took focus. `label` null clears. Returns false when there is no
 * usable selection, so the caller can leave the edit session alone.
 */
export function applySelectionRedaction(label: string | null): boolean {
  if (!restoreEditSelection()) return false
  const sel = window.getSelection()
  if (!sel?.rangeCount) return false
  const range = sel.getRangeAt(0)
  if (range.collapsed) return false
  return label === null ? unmarkRange(range) : markRange(range, label)
}

/**
 * Per-paragraph format while editing: mark the paragraph divs covered by the
 * caret/selection; extractParagraphs carries the marks to the main process on commit.
 * Toggle-off (clicking the active bullet kind again) resolves against the first covered
 * paragraph's current state. Returns false when no editor selection is available
 * (the caller falls back to the element-level op).
 */
export function applySelectionParagraphFormat(patch: {
  bullet?: 'char' | 'number' | 'blip' | 'none'
  bulletChar?: string
  bulletFont?: string
  numType?: string
  startAt?: number
  bulletImage?: { base64: string; ext: string }
  lineSpacingPct?: number
  lineSpacingPt?: number
  marLEmu?: number
  indentEmu?: number
  spaceBeforePt?: number
  spaceAfterPt?: number
  rtl?: boolean
  eaLnBrk?: boolean
  latinLnBrk?: boolean
  hangingPunct?: boolean
}): boolean {
  const sel = window.getSelection()
  if (!sel?.rangeCount) return false
  const range = sel.getRangeAt(0)
  // Editor root resolved from the selection itself (works when a keep-edit control holds focus)
  const startEl =
    range.startContainer instanceof HTMLElement
      ? range.startContainer
      : range.startContainer.parentElement
  const root =
    startEl?.closest('[data-src-para]')?.parentElement ??
    (startEl?.querySelector('[data-src-para]') ? startEl : null) ??
    (savedSel?.root.isConnected ? savedSel.root : null)
  if (!root) return false
  const blocks = Array.from(root.children).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && el.tagName === 'DIV' && range.intersectsNode(el),
  )
  if (!blocks.length) return false
  let bullet = patch.bullet
  if (bullet && bullet !== 'none' && !patch.bulletChar && !patch.numType && !patch.bulletImage) {
    if (listKind(blocks[0]!) === bullet) bullet = 'none'
  }
  for (const b of blocks) {
    if (bullet) {
      b.dataset.bullet = bullet
      if (bullet === 'char' && patch.bulletChar) {
        b.dataset.bulletChar = patch.bulletChar
        if (patch.bulletFont) b.dataset.bulletFont = patch.bulletFont
        else delete b.dataset.bulletFont
      } else if (bullet !== 'char') {
        delete b.dataset.bulletChar
        delete b.dataset.bulletFont
      }
      if (bullet === 'number') {
        if (patch.numType) b.dataset.numType = patch.numType
        if (patch.startAt != null) b.dataset.startAt = String(patch.startAt)
      } else {
        delete b.dataset.numType
        delete b.dataset.startAt
      }
      if (bullet === 'blip' && patch.bulletImage) {
        const { base64, ext } = patch.bulletImage
        b.dataset.bulletImgSrc = `data:${IMAGE_MIME[ext.toLowerCase()] ?? 'image/png'};base64,${base64}`
        b.dataset.bulletImgExt = ext
      } else if (bullet !== 'blip') {
        delete b.dataset.bulletImgSrc
        delete b.dataset.bulletImgExt
      }
      refreshEditorBullet(b, root)
    } else if (
      (patch.numType != null || patch.startAt != null) &&
      (b.dataset.bullet ?? b.dataset.hadBullet) === 'number'
    ) {
      // Standalone scheme / start number: only numbered paragraphs, committed as a number mark
      b.dataset.bullet = 'number'
      if (patch.numType) b.dataset.numType = patch.numType
      if (patch.startAt != null) b.dataset.startAt = String(patch.startAt)
      refreshEditorBullet(b, root)
    }
    if (patch.lineSpacingPct != null) {
      b.dataset.lineSpacingPct = String(patch.lineSpacingPct)
    }
    if (patch.lineSpacingPt != null) {
      b.dataset.lineSpacingPt = String(patch.lineSpacingPt)
      delete b.dataset.lineSpacingPct
    } else if (patch.lineSpacingPct != null) delete b.dataset.lineSpacingPt
    if (patch.lineSpacingPct != null || patch.lineSpacingPt != null) refitLines(b)
    if (patch.marLEmu != null) {
      b.dataset.marLEmu = String(patch.marLEmu)
      const side = root.style.writingMode ? 'marginInlineStart' : 'marginLeft'
      b.style[side] = `${(patch.marLEmu / 9525) * editorScale(root)}px`
    }
    if (patch.indentEmu != null) {
      b.dataset.indentEmu = String(patch.indentEmu)
      const px = (patch.indentEmu / 9525) * editorScale(root)
      if (b.dataset.bulletText == null) b.style.textIndent = `${px}px`
      else if (px < 0) {
        b.style.setProperty('--bullet-w', `${-px}px`)
        b.style.setProperty('--bullet-hang', `${-px}px`)
      }
    }
    if (patch.spaceBeforePt != null) {
      b.dataset.spaceBeforePt = String(patch.spaceBeforePt)
      respace(b, 'before', patch.spaceBeforePt)
    }
    if (patch.spaceAfterPt != null) {
      b.dataset.spaceAfterPt = String(patch.spaceAfterPt)
      respace(b, 'after', patch.spaceAfterPt)
    }
    if (patch.rtl != null) {
      b.dataset.rtl = patch.rtl ? '1' : '0'
      b.dir = patch.rtl ? 'rtl' : 'ltr' // live preview; the canvas re-lays out on commit
    }
    for (const k of BREAK_SWITCHES) if (patch[k] != null) b.dataset[k] = patch[k] ? '1' : '0'
  }
  const touched = new Set(blocks)
  // Start at belongs to the list, not the paragraph: PowerPoint stamps it on every consecutive
  // numbered paragraph of the scheme (the layout counter restarts on a differing startAt), so a
  // caret or partial selection extends it over the surrounding run
  if (patch.startAt != null) {
    const isNum = (el: Element | null): el is HTMLElement =>
      el instanceof HTMLElement &&
      el.tagName === 'DIV' &&
      (el.dataset.bullet ?? el.dataset.hadBullet) === 'number'
    const schemeOf = (el: HTMLElement) =>
      el.dataset.numType ?? el.dataset.hadNumType ?? 'arabicPeriod'
    const seeds = blocks.filter(isNum)
    if (seeds.length) {
      const scheme = schemeOf(seeds[0]!)
      const extend = (from: HTMLElement, dir: 'previousElementSibling' | 'nextElementSibling') => {
        for (let el = from[dir]; isNum(el) && schemeOf(el) === scheme; el = el[dir]) {
          if (touched.has(el)) continue
          el.dataset.bullet = 'number'
          el.dataset.startAt = String(patch.startAt)
          touched.add(el)
          refreshEditorBullet(el, root)
        }
      }
      extend(seeds[0]!, 'previousElementSibling')
      extend(seeds[seeds.length - 1]!, 'nextElementSibling')
      // Each preview counts from the run's first sibling, which the walk may have just stamped
      for (const el of touched) if (isNum(el)) refreshEditorBullet(el, root)
    }
  }
  // Numbers count from earlier siblings, so a kind/scheme/start change re-numbers the
  // numbered paragraphs below the selection too — only those that already preview a
  // ::before (mirrored RTL / vertical paragraphs never got one and must not gain a margin)
  if (bullet || patch.numType != null || patch.startAt != null) {
    for (const el of Array.from(root.children)) {
      if (!(el instanceof HTMLElement) || el.tagName !== 'DIV' || touched.has(el)) continue
      if ((el.dataset.bullet ?? el.dataset.hadBullet) === 'number' && el.dataset.bulletText != null)
        refreshEditorBullet(el, root)
    }
  }
  return true
}

/** Effective base direction at the editing selection, read from the overlay DOM (computed
 * direction covers dir="auto" inference and explicit toggles alike). undefined = no overlay
 * mounted; null = mixed. */
export function liveRtl(): boolean | null | undefined {
  const root = document.querySelector('[data-src-para]')?.parentElement
  if (!(root instanceof HTMLElement)) return undefined
  const blocks = Array.from(root.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.tagName === 'DIV',
  )
  if (!blocks.length) return false
  const sel = window.getSelection()
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null
  const found = new Set<boolean>()
  for (const b of blocks) {
    if (range && !range.intersectsNode(b)) continue
    found.add(window.getComputedStyle(b).direction === 'rtl')
  }
  if (!found.size) for (const b of blocks) found.add(window.getComputedStyle(b).direction === 'rtl')
  return found.size === 1 ? [...found][0]! : null
}

/** Bullet-gallery highlight while editing: union of the live paragraph marks across the edit
 * root ('' = none, '#num' = numbered, glyph = char bullet). `undefined` = no uncommitted
 * paragraph-format change, the render tree is still accurate; `null` = unknowable (mixed, or a
 * re-toggled char bullet whose glyph lives only in the engine's uncommitted state). */
export function liveBulletChar(): string | null | undefined {
  const root = document.querySelector('[data-src-para]')?.parentElement
  if (!root) return undefined
  const blocks = Array.from(root.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.tagName === 'DIV',
  )
  if (!blocks.length || !blocks.some((b) => b.dataset.bullet)) return undefined
  const found = new Set<string>()
  for (const b of blocks) {
    const kind = b.dataset.bullet ?? b.dataset.hadBullet
    if (!kind || kind === 'none') {
      found.add('')
      continue
    }
    if (kind === 'number') {
      found.add(`#num:${b.dataset.numType ?? b.dataset.hadNumType ?? 'arabicPeriod'}`)
      continue
    }
    if (kind === 'blip') {
      found.add('#img')
      continue
    }
    // char: explicit glyph from the gallery, engine default ('•') for a fresh bullet; a
    // paragraph whose original glyph never reached the DOM stays unknowable
    const glyph = b.dataset.bulletChar
      ? bulletRunText(b.dataset.bulletChar, b.dataset.bulletFont)
      : b.dataset.bullet === 'char' && (b.dataset.hadBullet ?? 'none') === 'none'
        ? '•'
        : null
    if (glyph == null) return null
    found.add(glyph)
  }
  return found.size === 1 ? [...found][0]! : null
}

/** Paragraph alignment at the editing selection, read from the overlay DOM (execCommand
 * justify* products live only there until commit). Blocks intersecting the selection count —
 * the caret's block when collapsed; a block with no inline text-align falls back to the
 * root's, then 'left' (the engine default, so some alignment is always current).
 * undefined = no overlay mounted; null = mixed. */
export function liveAlign(): EditParagraph['align'] | null {
  const root = document.querySelector('[data-src-para]')?.parentElement
  if (!(root instanceof HTMLElement)) return undefined
  const rootAlign = cssAlign(root.style.textAlign)
  const blocks = Array.from(root.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.tagName === 'DIV',
  )
  if (!blocks.length) return rootAlign ?? 'left'
  const sel = window.getSelection()
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null
  const found = new Set<NonNullable<EditParagraph['align']>>()
  for (const b of blocks) {
    if (range && !range.intersectsNode(b)) continue
    found.add(blockAlign(b) ?? rootAlign ?? 'left')
  }
  // selection outside the overlay (e.g. focus stolen by ribbon chrome): read all blocks
  if (!found.size) for (const b of blocks) found.add(blockAlign(b) ?? rootAlign ?? 'left')
  return found.size === 1 ? [...found][0]! : null
}

/** Increase / Decrease List Level on the paragraphs the selection is in; false when it is not in the editor. */
export function moveSelectionLevel(delta: 1 | -1): boolean {
  const root = document.querySelector('[data-src-para]')?.parentElement
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!root || !range || !root.contains(range.startContainer)) return false
  shiftIndentLevel(root, range, delta)
  return true
}

const JUSTIFY = {
  left: 'justifyLeft',
  center: 'justifyCenter',
  right: 'justifyRight',
  justify: 'justifyFull',
  dist: 'justifyFull',
} as const

/** Aligns the paragraphs the selection is in. */
export function applySelectionAlign(align: NonNullable<EditParagraph['align']>): void {
  document.execCommand(JUSTIFY[align])
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  const root = document.querySelector('[data-src-para]')?.parentElement
  for (const b of root && range ? Array.from(root.children) : [])
    if (b instanceof HTMLElement && range!.intersectsNode(b))
      b.style.textAlignLast = align === 'dist' ? 'justify' : ''
}

/** The ratio the text in `el` is shrunk by to fit its box; 1 once all of it was given a size */
const fitAround = (el: HTMLElement): number =>
  Number(el.closest<HTMLElement>('[data-fit]')?.dataset.fit) || 1

/** The size (pt) the text in `el` shows at, raised text at that of the text it stands by. */
function sizeShown(el: HTMLElement, root: HTMLElement): number {
  for (let at: HTMLElement | null = el; at; at = at === root ? null : at.parentElement) {
    const { fontSize } = at.style
    if (!fontSize) continue
    const { sizePt, shownSize } = at.dataset
    return sizePt && shownSize === fontSize
      ? shrunkPt(Number(sizePt), fitAround(at))
      : pxToPt(parseFloat(fontSize), editorScale(root))
  }
  return DEFAULT_FONT_SIZE_PT
}

/** Gives `el` a size of its own, `pt` in the file, and shows it at `shown`. */
function showSize(el: HTMLElement, pt: number, shown: number, root: HTMLElement): void {
  const drawn = shown * (baselineAround(el, root) ? SCRIPT_SIZE_RATIO : 1)
  el.style.fontSize = `${(drawn * 96 * editorScale(root)) / 72}px`
  Object.assign(el.dataset, { sized: '', sizePt: String(pt), shownSize: el.style.fontSize })
}

/**
 * Sizes each stretch of the selected text, and the blank lines in it: `next` is given the size it
 * shows at. As PowerPoint does in a box that shrinks its text, a part of it is written larger, to
 * show at the size asked for; sizing all of it drops the ratio, which the commit finds anew.
 */
function sizeSelection(next: (shown: number) => number): void {
  const root = document.activeElement
  const sel = window.getSelection()
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null
  if (!(root instanceof HTMLElement) || !root.isContentEditable || !range || range.collapsed) return
  const all = range.toString() === root.textContent
  const sized = wrapRange(range, root, true).map((span) => {
    const held = span.parentElement!
    const pt = next(sizeShown(held, root))
    // a size given before is replaced, not covered
    const again = held.dataset.sized !== undefined && held.childNodes.length === 1
    if (again) span.replaceWith(...span.childNodes)
    const el = again ? held : span
    if (all) el.dataset.fit = '1'
    const fit = fitAround(el)
    showSize(el, fit < 1 ? Math.max(1, Math.round(pt / fit)) : pt, pt, root)
    // the widths measured for it no longer hold
    releaseFragment(el.closest('[data-layout-fragment]'))
    return el
  })
  reselectSpans(sized)
}

/** Font size increase/decrease while editing, along the PowerPoint ladder or by one point. */
export function resizeSelectionFont(dir: 1 | -1, mode: FontSizeStep['mode'] = 'ladder'): void {
  sizeSelection((shown) => applyFontSizeStep(shown, { dir, mode }))
}

/** Set an absolute font size (pt) on the selection while editing. */
export function setSelectionFontSizePt(pt: number): void {
  sizeSelection(() => pt)
}

/** replaceWith kills the live selection — re-select the new spans so the highlight and repeated grow/shrink clicks survive */
function reselectSpans(spans: HTMLElement[]): void {
  if (!spans.length) return
  new Set(spans.map((span) => span.closest<HTMLElement>('[data-src-para]'))).forEach(
    (p) => p && refitLines(p),
  )
  const sel = window.getSelection()
  if (!sel) return
  const range = document.createRange()
  range.setStartBefore(spans[0]!)
  range.setEndAfter(spans[spans.length - 1]!)
  sel.removeAllRanges()
  sel.addRange(range)
  saveEditSelection()
}

/** css font-family list → first family name (unquoted). Save/display only care about the preferred font. */
export function firstFontFamily(cssList: string): string {
  return (cssList.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '')
}

/** Change the selection's font while editing, for the scripts the font has. */
export function applySelectionFontFamily(family: string): void {
  applySelectionRunMarks(facesOf(family))
}

// Viewport px font size → pt (divide back by viewport scale × autofit fontScale), to the
// hundredth, which is what the file has it to
function pxToPt(px: number, norm: number): number {
  return Math.round((px * 7200) / (96 * norm)) / 100
}

function normalizeCss(c: string): string {
  if (/^#?[0-9A-Fa-f]{8}$/.test(c)) return `#${c.replace(/^#/, '').slice(0, 6)}`
  return c.startsWith('#') ? c : `#${c}`
}

function rgbToHex(rgb: string): string | undefined {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb)
  if (!m) return undefined
  const h = (n: string) => parseInt(n, 10).toString(16).padStart(2, '0')
  return `#${h(m[1]!)}${h(m[2]!)}${h(m[3]!)}`.toUpperCase()
}

/**
 * Change the case of the editor selection in place. Text nodes are rewritten one by one, so
 * every span keeps its formatting; the selection is transformed as one string (with a line
 * break between paragraphs) so sentence and word starts read across spans. transform must
 * keep the string length. Returns false when there is no non-empty selection in the editor.
 */
export function applySelectionCase(transform: (text: string) => string): boolean {
  const root = document.activeElement
  if (!(root instanceof HTMLElement) || !root.isContentEditable) return false
  const sel = window.getSelection()
  if (!sel?.rangeCount || sel.getRangeAt(0).collapsed) return false
  const range = sel.getRangeAt(0)
  const parts: Array<{ node: Text; start: number; end: number; at: number }> = []
  let joined = ''
  let lastBlock: Element | null = null
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!range.intersectsNode(node)) continue
    const start = node === range.startContainer ? range.startOffset : 0
    const end = node === range.endContainer ? range.endOffset : node.data.length
    if (end <= start) continue
    const block = node.parentElement?.closest('[data-src-para], p, div') ?? null
    if (parts.length && block !== lastBlock) joined += '\n'
    lastBlock = block
    parts.push({ node, start, end, at: joined.length })
    joined += node.data.slice(start, end)
  }
  if (!parts.length) return false
  const out = transform(joined)
  if (out.length !== joined.length || out === joined) return out === joined
  for (const p of parts) {
    const next = out.slice(p.at, p.at + (p.end - p.start))
    if (next === p.node.data.slice(p.start, p.end)) continue
    p.node.replaceData(p.start, p.end - p.start, next)
    // Measured advances no longer match the new glyphs
    releaseFragment(fragmentAround(p.node, root))
  }
  const first = parts[0]!
  const last = parts[parts.length - 1]!
  const next = document.createRange()
  next.setStart(first.node, first.start)
  next.setEnd(last.node, last.end)
  sel.removeAllRanges()
  sel.addRange(next)
  saveEditSelection()
  return true
}

/** Character format the format painter carries between text selections (sizes in pt) */
export interface SelectionRunFormat {
  fontFamily?: string
  fontSizePt?: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  color?: string
}

/** Character format at the start of the editor selection; null when no editor holds a non-empty selection */
export function selectionRunFormat(): SelectionRunFormat | null {
  const root = document.activeElement
  if (!(root instanceof HTMLElement) || !root.isContentEditable) return null
  const sel = window.getSelection()
  if (!sel?.rangeCount || sel.getRangeAt(0).collapsed) return null
  const el = selectedTexts()?.texts[0]!.parentElement
  if (!el || !root.contains(el)) return null
  const cs = window.getComputedStyle(el)
  const family = firstFontFamily(cs.fontFamily)
  const color = rgbToHex(cs.color)
  return {
    ...(family ? { fontFamily: family } : {}),
    fontSizePt: sizeShown(el, root),
    bold: document.queryCommandState('bold'),
    italic: document.queryCommandState('italic'),
    underline: document.queryCommandState('underline'),
    strike: document.queryCommandState('strikeThrough'),
    ...(color ? { color } : {}),
  }
}

/** Paint a character format onto the editor selection; false when there is no non-empty selection */
export function applySelectionRunFormat(fmt: SelectionRunFormat): boolean {
  const root = document.activeElement
  if (!(root instanceof HTMLElement) || !root.isContentEditable) return false
  const sel = window.getSelection()
  if (!sel?.rangeCount || sel.getRangeAt(0).collapsed) return false
  if (fmt.fontFamily) applySelectionFontFamily(fmt.fontFamily)
  if (fmt.fontSizePt) setSelectionFontSizePt(fmt.fontSizePt)
  const toggles: Array<[string, boolean]> = [
    ['bold', fmt.bold],
    ['italic', fmt.italic],
    ['underline', fmt.underline],
    ['strikeThrough', fmt.strike],
  ]
  for (const [cmd, want] of toggles) {
    const on = document.queryCommandState(cmd)
    if (want && !on) document.execCommand(cmd)
    else if (!want && on) document.execCommand(cmd)
    else if (!want) {
      // Reports off for a partly formatted selection: turn it fully on, then off
      document.execCommand(cmd)
      if (document.queryCommandState(cmd)) document.execCommand(cmd)
    }
  }
  if (fmt.color) {
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand('foreColor', false, fmt.color)
  }
  return true
}

/** Highlight the editor selection (#RRGGBB) or clear it (null); false outside the editor */
export function applySelectionHighlight(hex: string | null): boolean {
  const root = document.activeElement
  if (!(root instanceof HTMLElement) || !root.isContentEditable) return false
  document.execCommand('styleWithCSS', false, 'true')
  document.execCommand('hiliteColor', false, hex ?? 'transparent')
  return true
}

/** Set the character spacing (pt; 0 = normal) of the editor selection; false without one. */
export function applySelectionLetterSpacing(pt: number): boolean {
  return applySelectionRunMarks({ letterSpacingPt: pt })
}
