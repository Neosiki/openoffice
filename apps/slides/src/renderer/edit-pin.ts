/**
 * Holds the text under edit where the canvas drew it.
 *
 * The editor is a flow of the browser's own. Its lines stand on the metrics of each face, and its
 * tab stops, superscripts and column breaks follow other rules than the layout, so the flow comes
 * near the laid-out text but not onto it. What is left is measured here, fragment by fragment, and
 * taken off with a relative offset: nothing moves when editing starts. The offsets have no part in
 * the flow, so typing moves the text around them as it would without.
 */
import { graphemes, type GlyphRun, type TextLine } from '@genoffice/pptx-render'
import { displayFontFamily, konvaBaselineDrop } from './konva-adapter'

/**
 * How the lines of the text under edit lie: level (a turned box is edited as level text, with its
 * frame turned), in columns from right to left with the East Asian letters upright (eaVert), or
 * as letters stacked one on another (wordArtVert, wordArtVertRtl).
 */
export type EditorFlow = 'level' | 'columns' | 'stack'

/** A fragment of the editor and what it stands for: a run of the lines the editor was built from. */
export interface EditorPiece {
  el: HTMLElement
  run: GlyphRun
  line: TextLine
}

interface FontBox {
  height: number
  ascent: number
  /** How far one upright ideograph moves the pen down a column */
  step: number
}

/** Browser inline-box metrics of a font (Chromium: an inline text box is exactly ascent+descent
 * tall, and a zero-size inline-block probe sits on the baseline). Cached per font; zero in
 * layout-less environments (jsdom). */
const fontBoxCache = new Map<string, FontBox>()

function browserFontBox(run: GlyphRun): FontBox {
  const family = displayFontFamily(run.fontFamily)
  const key = `${family}|${Math.round(run.fontSizePx * 10)}|${run.bold ? 'b' : ''}${run.italic ? 'i' : ''}`
  const hit = fontBoxCache.get(key)
  if (hit) return hit
  const host = document.createElement('div')
  host.style.cssText =
    'position:absolute;left:-9999px;top:0;visibility:hidden;line-height:normal;white-space:pre'
  host.style.fontFamily = family
  host.style.fontSize = `${run.fontSizePx}px`
  host.style.fontWeight = run.bold ? 'bold' : 'normal'
  host.style.fontStyle = run.italic ? 'italic' : 'normal'
  const text = document.createElement('span')
  text.textContent = 'Hg'
  const probe = document.createElement('span')
  probe.style.cssText = 'display:inline-block;width:0;height:0'
  const upright = document.createElement('div')
  upright.style.writingMode = 'vertical-rl'
  const letter = document.createElement('span')
  letter.textContent = '가'
  upright.append(letter)
  host.append(text, probe, upright)
  document.body.appendChild(host)
  // Fractional, unlike offsetTop which rounds to whole px. From the top of the text and not of its
  // line, which has half of the font's line gap above it
  const { top, height } = text.getBoundingClientRect()
  const box = {
    height,
    ascent: probe.getBoundingClientRect().top - top,
    step: letter.getBoundingClientRect().height,
  }
  host.remove()
  fontBoxCache.set(key, box)
  return box
}

let inkCtx: CanvasRenderingContext2D | null | undefined

/**
 * How much too low the browser hangs an upright letter whose face has vertical metrics (px): it
 * hangs it by its ink, and takes for that the box of whole pixels around it.
 */
function inkSlack(run: GlyphRun): number {
  if (inkCtx === undefined) inkCtx = document.createElement('canvas').getContext('2d')
  if (!inkCtx) return 0
  const ctx = inkCtx
  const letter = graphemes(run.text)[0]!
  const style = `${run.italic ? 'italic ' : ''}${run.bold ? 'bold ' : ''}`
  const family = displayFontFamily(run.fontFamily, run.standIn)
  const top = (px: number): number => {
    ctx.font = `${style}${px}px ${family}`
    return ctx.measureText(letter).actualBoundingBoxAscent
  }
  return top(run.fontSizePx) - top(1000) * (run.fontSizePx / 1000)
}

/** Whether the browser steps upright letters of the font by its height, for want of vertical
 *  metrics: it hangs them from the ascent then. */
const stepsByHeight = (font: FontBox, run: GlyphRun): boolean =>
  font.step > 0 &&
  Math.abs(font.step - font.height) < 0.6 &&
  Math.abs(font.step - run.fontSizePx) > 0.6

/** Where a fragment's text is in the box (its own pixels), before it is moved. */
interface Found {
  left: number
  top: number
  width: number
  height: number
}

/** Where the run of a fragment was drawn, less where its text is. */
type Miss = (piece: EditorPiece, at: Found) => { x: number; y: number }

/** The canvas hangs a turned run this far from its baseline (em) */
const HANG = 0.8

/** `origin` = the top left of the content area the lines are measured from. */
function levelMiss(origin: { x: number; y: number }): Miss {
  return ({ run }, at) => {
    // an equation is the picture of it, which stands on the baseline by its own height
    if (run.equation) {
      return {
        x: origin.x + run.x - at.left,
        y: origin.y + run.baselineY - (run.ascentPx ?? 0) - at.top,
      }
    }
    const family = displayFontFamily(run.fontFamily)
    const drop = konvaBaselineDrop(family, run.fontSizePx, run.bold, run.italic)
    return {
      x: origin.x + run.x - at.left,
      y: origin.y + run.baselineY + drop - (at.top + browserFontBox(run).ascent),
    }
  }
}

/**
 * Columns: the fragments are of the level lines, the canvas drew the letters of `drawn`, one run
 * for each upright one. Both go down the same columns; across, an upright letter has its middle on
 * the middle of the column and lying text its baseline beside it.
 */
function columnMiss(origin: { x: number; y: number }, level: TextLine[], drawn: TextLine[]): Miss {
  const firstOf = new Map<GlyphRun, GlyphRun>()
  level.forEach((line, i) => {
    let at = 0
    const runs = drawn[i]?.runs ?? []
    for (const run of line.runs) {
      const first = runs[at]
      if (first) firstOf.set(run, first)
      let length = 0
      do length += runs[at++]?.text.length ?? run.text.length
      while (length < run.text.length)
    }
  })
  return ({ run }, at) => {
    const first = firstOf.get(run)
    if (!first) return { x: 0, y: 0 }
    const font = browserFontBox(run)
    const top = origin.y + run.x - at.top
    if (first.rotate90) {
      const baseline = origin.x + first.x - HANG * first.fontSizePx
      return { x: baseline - (at.left + font.height - font.ascent), y: top }
    }
    return {
      x: origin.x + first.x + first.widthPx / 2 - (at.left + at.width / 2),
      y:
        top +
        (stepsByHeight(font, run) ? (first.ascentPx ?? font.ascent) - font.ascent : -inkSlack(run)),
    }
  }
}

/**
 * An upright letter of the browser goes down by the vertical advance of its face, or by the height
 * of the face when it has none; the layout steps as PowerPoint does. The letters of a fragment are
 * spread by what is left between them.
 */
function spreadLetters({ el, run }: EditorPiece, length: number): void {
  const more = (run.widthPx - length) / graphemes(run.text).length
  if (Math.abs(more) < 0.05) return
  const wider = (px: string | undefined): string => `${(parseFloat(px ?? '') || 0) + more}px`
  el.style.letterSpacing = wider(el.style.letterSpacing)
  if (el.dataset.ownSpacing !== undefined) el.dataset.ownSpacing = wider(el.dataset.ownSpacing)
}

/** Stacked letters stand in the middle of their column, each on a baseline of the layout's. */
function stackMiss(origin: { x: number; y: number }): Miss {
  return ({ run }, at) => {
    const font = browserFontBox(run)
    const down = stepsByHeight(font, run)
      ? font.ascent
      : (run.faceDownPx ?? 0.88 * run.fontSizePx) + inkSlack(run)
    return {
      x: origin.x + run.x + run.widthPx / 2 - (at.left + at.width / 2),
      y: origin.y + run.baselineY - (at.top + down),
    }
  }
}

/**
 * Moves every fragment of a freshly built editor onto the run it stands for. `frame` is the box
 * the editor fills; `insets` are its content area's, and `drawn` the lines the canvas drew when
 * they are not the ones the editor was built from (columns).
 */
export function pinPieces(
  frame: HTMLElement,
  pieces: EditorPiece[],
  flow: EditorFlow,
  insets: { l: number; t: number },
  level: TextLine[] = [],
  drawn: TextLine[] = [],
): void {
  if (!pieces.length) return
  // Measured level: the client rects of turned text are the boxes around it
  const { transform } = frame.style
  frame.style.transform = 'none'
  const box = frame.getBoundingClientRect()
  const zoom = box.width / parseFloat(window.getComputedStyle(frame).width)
  const origin = { x: insets.l, y: insets.t }
  const miss =
    flow === 'level'
      ? levelMiss(origin)
      : flow === 'stack'
        ? stackMiss(origin)
        : columnMiss(origin, level, drawn)
  const range = document.createRange()
  const moves = !(zoom > 0)
    ? []
    : pieces.map((piece) => {
        range.selectNodeContents(piece.el)
        const rect = range.getClientRects()[0]
        if (!rect || !piece.run.text.trim()) return null
        const at = {
          left: (rect.left - box.left) / zoom,
          top: (rect.top - box.top) / zoom,
          width: rect.width / zoom,
          height: rect.height / zoom,
        }
        return { ...miss(piece, at), length: at.height }
      })
  frame.style.transform = transform
  if (flow === 'columns')
    moves.forEach((move, i) => {
      if (move) spreadLetters(pieces[i]!, move.length)
    })

  let para: Element | null = null
  let common = { x: 0, y: 0 }
  moves.forEach((move, i) => {
    if (!move) return
    const { el } = pieces[i]!
    const own = el.parentElement?.parentElement ?? null
    if (own !== para) {
      para = own
      common = move
    }
    if (Math.abs(move.x) < 0.05 && Math.abs(move.y) < 0.05) return
    el.style.position = 'relative'
    el.style.left = `${move.x}px`
    el.style.top = `${move.y}px`
    // The flow has it on another line, or past another tab stop, than its paragraph's others
    if (Math.abs(move.x - common.x) > 2 || Math.abs(move.y - common.y) > 2)
      el.dataset.pinnedFar = ''
  })
}

/**
 * An edit moves the text of its paragraph along the flow. What stood on the flow but for a hair
 * stays so; a fragment held elsewhere would go astray, and lets go before the flow changes.
 */
export function unpinFar(root: HTMLElement, at: AbstractRange): void {
  const paraOf = (node: Node): Node | null => {
    let n: Node | null = node
    while (n && n.parentNode !== root) n = n.parentNode
    return n
  }
  const from = paraOf(at.startContainer)
  const to = paraOf(at.endContainer) ?? from
  for (let p: Node | null = from; p; p = p === to ? null : p.nextSibling) {
    if (!(p instanceof HTMLElement)) continue
    p.querySelectorAll<HTMLElement>('[data-pinned-far]').forEach((el) => {
      el.style.left = ''
      el.style.top = ''
      delete el.dataset.pinnedFar
    })
  }
}
