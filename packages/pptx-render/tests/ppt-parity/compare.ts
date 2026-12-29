/** Lays the parity decks out with our engine and lists where the result differs from PowerPoint. */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as opentype from 'opentype.js'
import { openPptx } from '@genoffice/pptx-engine'
import {
  boldStep,
  buildRenderSlide,
  hangulSpace,
  LAYOUT_UNIT_PT,
  OpentypeMetrics,
  verticalReader,
  type FontMetricsProvider,
  type OpentypeFontLike,
  type RenderNode,
  type RenderTextLayout,
  type RunStyle,
} from '../../src/index'
import { faceSlot } from '../../src/line-rules'
import { buildDeck, FONT_FILES, type ParityDeck } from './decks'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../../../..')

/** [text, left, top, height, width] in points, measured from the box. PowerPoint's height covers the
 * space around a paragraph; its width is null where it counts more than the ink. */
export type Line = [string, number, number, number, number | null]
export interface BoxAnswer {
  /** Shape height, or the row height for a table cell */
  h: number
  lines: Line[]
  /** Where every letter starts, line by line, without the spaces a line ends in: from the left
   *  edge of the box, from its top in vertical text */
  letters?: number[][]
}
export interface Expected {
  powerpoint: string
  decks: Record<string, { fingerprint: string; boxes: Record<string, BoxAnswer> }>
}

export const CHECKS = ['lines', 'width', 'left', 'top', 'end', 'height', 'letters'] as const
export type Check = (typeof CHECKS)[number]
/** Box names that differ, per check */
export type Gaps = Record<Check, string[]>

const fonts = new Map<string, OpentypeFontLike>()
function font(style: RunStyle): OpentypeFontLike | undefined {
  const files = FONT_FILES[style.fontFamily]
  if (!files) return undefined
  const file = resolve(repo, style.bold ? files.bold : files.regular)
  const key = `${file}|${style.bold}`
  let f = fonts.get(key)
  if (!f) {
    const b = readFileSync(file)
    const bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
    f = opentype.parse(bytes) as unknown as OpentypeFontLike
    f.vertical = verticalReader(bytes, f)
    f.hangulSpace = hangulSpace(new DataView(bytes), 0, f)
    if (style.bold) f.boldStep = boldStep(new DataView(bytes))
    fonts.set(key, f)
  }
  return f
}

export const bundledMetrics = (): FontMetricsProvider => new OpentypeMetrics(font)

/** PowerPoint reports the stored characters: ignore spacing and the case an all-caps run shows */
const key = (t: string): string => t.replace(/\s+/g, '').toLowerCase()

function linesOf(text: RenderTextLayout, k: number): Line[] {
  return text.lines.map((l) => {
    const runs = [...l.runs]
      .filter((r) => !r.isBullet)
      .sort((a, b) => (a.logicalOrder ?? 0) - (b.logicalOrder ?? 0))
    const left = Math.min(...runs.map((r) => r.x))
    const right = Math.max(...runs.map((r) => r.x + r.widthPx))
    return [
      runs.map((r) => r.text).join('') + (l.trailingText ?? ''),
      runs.length ? (text.insets.l + left) / k : 0,
      (text.insets.t + l.top) / k,
      l.height / k,
      runs.length ? (right - left) / k : 0,
    ]
  })
}

function lettersOf(text: RenderTextLayout, k: number, metrics: FontMetricsProvider): number[][] {
  // every letter is as wide as a whole number of layout units
  const unit = LAYOUT_UNIT_PT * k
  return text.lines.map((l) =>
    l.runs
      .filter((r) => !r.isBullet)
      .flatMap((r) => {
        let x = text.insets.l + r.x
        if (text.vert) {
          // An upright letter hangs from the start of its step. A bracket is drawn by its ink,
          // which says nothing about that start
          if (!r.rotate90) return [(text.insets.t + r.baselineY - r.ascentPx!) / k]
          if (text.vert === 'eaVert' && faceSlot(r.text, 'ko') === 'ea') return [NaN]
          x = text.insets.t + r.baselineY - 0.8 * r.fontSizePx
        }
        return [...r.text].map((letter) => {
          const at = x / k
          x += Math.round(metrics.measure(letter, r) / unit) * unit
          x += (r.letterSpacingPx ?? 0) + (r.justifyExtraPx ?? 0)
          return at
        })
      }),
  )
}

interface OurAnswer extends BoxAnswer {
  turned: boolean
  /** What the last line reaches, from the top of the box; absent where it says nothing */
  end?: number
}

/** Name -> our answer, in the same shape as PowerPoint's */
export async function layOut(
  deck: ParityDeck,
  metrics: FontMetricsProvider,
): Promise<Map<string, OurAnswer>> {
  const { deck: model } = await openPptx(await buildDeck(deck))
  const out = new Map<string, OurAnswer>()
  for (const slide of model.slides) {
    const names = new Map(slide.elements.map((e) => [e.id, e.name ?? '']))
    const rs = buildRenderSlide(slide, model.size, { fitWidthPx: 1920, metrics })
    const k = rs.widthPx / 960
    const visit = (n: RenderNode): void => {
      const name = names.get(n.sourceId)
      if (n.decoration || name === undefined) return
      if (n.type === 'table') {
        for (const c of n.cells)
          out.set(`${name} | ${c.row + 1},${c.col + 1}`, {
            h: c.h / k,
            lines: c.text ? linesOf(c.text, k) : [],
            turned: false,
          })
      } else if ((n.type === 'shape' || n.type === 'text') && n.text) {
        const { insets, lines, inkBottom, columns, vert } = n.text
        out.set(name, {
          h: n.box.h / k,
          lines: linesOf(n.text, k),
          turned: !!vert,
          letters: lettersOf(n.text, k, metrics),
          ...(inkBottom && !columns && !vert
            ? { end: (insets.t + (lines[0]?.top ?? 0) + inkBottom) / k }
            : {}),
        })
      }
    }
    rs.nodes.forEach(visit)
  }
  return out
}

const near = (a: number, b: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance

export function differences(
  expected: Record<string, BoxAnswer>,
  ours: Map<string, OurAnswer>,
): Gaps {
  const gaps: Gaps = {
    lines: [],
    width: [],
    left: [],
    top: [],
    end: [],
    height: [],
    letters: [],
  }
  for (const [name, want] of Object.entries(expected)) {
    const got = ours.get(name)
    const w = want.lines.filter((l) => key(l[0]))
    const g = (got?.lines ?? []).filter((l) => key(l[0]))
    if (w.map((l) => key(l[0])).join('\n') !== g.map((l) => key(l[0])).join('\n')) {
      gaps.lines.push(name)
      continue // positions of different lines say nothing
    }
    const apart = (a: number, b: number): boolean => !Number.isNaN(b) && !near(a, b, 0.3)
    if (want.letters?.some((row, i) => row.some((x, j) => apart(x, got!.letters![i]![j]!))))
      gaps.letters.push(name)
    if (got!.turned || !w.length) continue
    const cell = / \| \d+,\d+$/.test(name)
    if (!w.every((l, i) => l[4] === null || near(l[4], g[i]![4]!, Math.max(0.8, l[4] * 0.006))))
      gaps.width.push(name)
    if (!cell && !w.every((l, i) => near(l[1], g[i]![1], 1))) gaps.left.push(name)
    // Cell bounds leave the top inset out, so only the pitch of a cell's lines can be compared
    const [dw, dg] = cell ? [w[0]![2], g[0]![2]] : [0, 0]
    // Our line sits inside PowerPoint's, which also holds the paragraph's space before and after
    // (and drops the extra leading under the last line of the box)
    const inside = (l: Line, m: Line, last: boolean): boolean =>
      m[2] - dg >= l[2] - dw - 0.8 && (last || m[2] - dg + m[3] <= l[2] - dw + l[3] + 0.8)
    if (!w.every((l, i) => inside(l, g[i]!, i === w.length - 1))) gaps.top.push(name)
    // Down to the ink of the last line, which holds the spacing of every line above it as well
    const bottom = want.lines[want.lines.length - 1]!
    if (got!.end !== undefined && !near(bottom[2] + bottom[3], got!.end, 0.25)) gaps.end.push(name)
    if (cell && !near(want.h, got!.h, 0.8)) gaps.height.push(name)
  }
  return gaps
}
