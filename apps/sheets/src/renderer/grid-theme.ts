/**
 * Another theme for a workbook that is all in the grid.
 *
 * The cells of such a workbook are not read from the file again: the grid has
 * results, sorts and moves the file does not. So the styles they name change in
 * their place: a color or font that a style of the file had from the theme is
 * replaced by the new one wherever it is used the same way.
 */
import type { IStyleData, Nullable } from '@univerjs/core'

import type { WorkbookFile } from '../shared/desktop-api'
import type { UniverRuntime } from './univer-state'
import { forceRepaintActiveSheet, toUniverStyle } from './univer-sync'

type FileStyle = WorkbookFile['styles'][number]

/** By where they are used (text, fill, edges, font): the old value and the new. */
type Replacements = Record<'cl' | 'bg' | 'bd' | 'ff', Map<string, string>>

const EDGES = ['t', 'b', 'l', 'r'] as const
const rgbOf = (color: unknown): string | undefined =>
  (color as { rgb?: string } | null | undefined)?.rgb || undefined

function replacementsOf(before: readonly FileStyle[], after: readonly FileStyle[]): Replacements {
  const found: Replacements = { cl: new Map(), bg: new Map(), bd: new Map(), ff: new Map() }
  const note = (use: keyof Replacements, from: Nullable<string>, to: Nullable<string>): void => {
    if (from && to && from !== to) found[use].set(from, to)
  }
  before.forEach((style, at) => {
    const next = after[at]
    if (!next || next === style) return
    const [from, to] = [toUniverStyle(style), toUniverStyle(next)]
    note('cl', rgbOf(from.cl), rgbOf(to.cl))
    note('bg', rgbOf(from.bg), rgbOf(to.bg))
    note('ff', from.ff, to.ff)
    for (const edge of EDGES) note('bd', rgbOf(from.bd?.[edge]?.cl), rgbOf(to.bd?.[edge]?.cl))
  })
  return found
}

/** The style in the new theme; itself when nothing of it came from the theme. */
export function rethemed(style: IStyleData, replacements: Replacements): IStyleData {
  let next = style
  const text = replacements.cl.get(rgbOf(style.cl) ?? '')
  if (text) next = { ...next, cl: { rgb: text } }
  const fill = replacements.bg.get(rgbOf(style.bg) ?? '')
  if (fill) next = { ...next, bg: { rgb: fill } }
  const font = replacements.ff.get(style.ff ?? '')
  if (font) next = { ...next, ff: font }
  for (const edge of EDGES) {
    const border = next.bd?.[edge]
    const color = replacements.bd.get(rgbOf(border?.cl) ?? '')
    if (border && color)
      next = { ...next, bd: { ...next.bd, [edge]: { ...border, cl: { rgb: color } } } }
  }
  return next
}

export function rethemeGrid(
  runtime: UniverRuntime,
  before: readonly FileStyle[],
  after: readonly FileStyle[],
): void {
  const styles = runtime.univerAPI.getActiveWorkbook()?.getWorkbook().getStyles()
  if (!styles) return
  const replacements = replacementsOf(before, after)
  for (const [id, style] of Object.entries(styles.toJSON())) {
    if (!style) continue
    const next = rethemed(style, replacements)
    if (next === style) continue
    styles.remove(id)
    styles.addCustomStyle(id, next)
  }
  forceRepaintActiveSheet(runtime)
}
