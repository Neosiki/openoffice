/**
 * The text a pick of the ribbon is for while nothing is being typed: that of the selected objects,
 * the members of selected groups included, or of the cells picked in a table. The font and paragraph
 * buttons show what it has in common, and the dialogs open with it.
 */
import {
  isWideChar,
  shrunkPt,
  statedPt,
  type GlyphRun,
  type ParaFormat,
  type RenderNode,
  type RenderTextLayout,
} from '@genoffice/pptx-render'
import type { ActionCtx } from './action-context'
import { targetCellRefs } from './table-actions'

type Cells = Array<{ row: number; col: number }> | null

/** The text of an object: a box, the members of a group, `cells` of a table or all of them. */
export const textOf = (node: RenderNode | undefined, cells: Cells = null): RenderTextLayout[] =>
  node?.type === 'group'
    ? node.children.flatMap((child) => textOf(child))
    : node?.type === 'table'
      ? node.cells
          .filter((c) => !cells || cells.some((at) => at.row === c.row && at.col === c.col))
          .flatMap((c) => c.text ?? [])
      : node && (node.type === 'text' || node.type === 'shape')
        ? [node.text ?? []].flat()
        : []

export function pickedText(
  ctx: Pick<ActionCtx, 'selectedIds' | 'findNodeCtx' | 'tableSelection'>,
): RenderTextLayout[] {
  const cells = targetCellRefs(ctx)
  return ctx.selectedIds.flatMap((id) => textOf(ctx.findNodeCtx(id)?.node, cells))
}

export const runsOf = (text: RenderTextLayout[]): GlyphRun[] =>
  text
    .flatMap((t) => t.lines)
    .flatMap((l) => l.runs)
    .filter((r) => !r.isBullet && r.text.trim())

export const paraFormats = (text: RenderTextLayout[]): ParaFormat[] =>
  text.flatMap((t) => t.lines).flatMap((l) => l.para ?? [])

export const isEastAsian = (text: string | null): boolean =>
  [...(text ?? '')].some((ch) => isWideChar(ch.codePointAt(0) ?? 0))

/** The value all of them have; null when they differ, or without any */
export const shared = <T>(values: readonly T[]): T | null =>
  values.length && values.every((v) => v === values[0]) ? values[0]! : null

/**
 * The faces text is set in, by the names the file has: that of its Latin letters, which East Asian
 * text has too, and that of its East Asian ones. null when they differ, or none says.
 */
export function facesOfRuns(runs: readonly GlyphRun[]): {
  latin: string | null
  eastAsian: string | null
} {
  const name = (r: GlyphRun) => r.srcFontFamily ?? r.fontFamily
  const eastAsian = runs.filter((r) => isEastAsian(r.text))
  return {
    latin: shared(runs.map((r) => r.latinFont ?? name(r))),
    eastAsian: shared(eastAsian.length ? eastAsian.map(name) : runs.map((r) => r.eaFont ?? null)),
  }
}

export interface FontStatus {
  /** '' when the text has more than one */
  family: string
  /** the smallest there is, to the tenth */
  sizePt: number
  sizeMixed: boolean
}

/** What the size box shows of text of these sizes (pt), as PowerPoint does */
export function sizeStatusOf(sizes: readonly number[]): Omit<FontStatus, 'family'> {
  const least = Math.min(...sizes)
  return { sizePt: Math.round(least * 10) / 10, sizeMixed: sizes.some((s) => s !== least) }
}

/**
 * What the font box and the size box show of picked text; null without any. The font is that of the
 * Latin letters, as in PowerPoint, and of East Asian text with none among it the one it is set in.
 * The size is the one drawn, in a box that shrinks its text to fit; spaces count, blank lines only
 * when there is nothing else.
 */
export function fontStatusOf(text: RenderTextLayout[], scale: number): FontStatus | null {
  const all = text.flatMap((t) =>
    t.lines
      .flatMap((l) => l.runs)
      .filter((r) => !r.isBullet)
      .map((r) => ({ r, size: shrunkPt(statedPt(r, scale), t.fontScale) })),
  )
  const typed = all.filter(({ r }) => r.text)
  const shown = typed.length ? typed : all
  if (!shown.length) return null
  const words = shown.map(({ r }) => r).filter((r) => r.text.trim())
  const { latin, eastAsian } = facesOfRuns(words.length ? words : shown.map(({ r }) => r))
  return {
    family: (words.length && words.every((r) => isEastAsian(r.text)) ? eastAsian : latin) ?? '',
    ...sizeStatusOf(shown.map(({ size }) => size)),
  }
}
