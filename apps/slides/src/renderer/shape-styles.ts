/** The quick styles of a shape, in the colors of the deck's theme, which it follows from then on. */
import type { ThemePaletteCell } from '@genoffice/ui'

export interface ShapeStylePreset {
  fill: ThemePaletteCell
  stroke: ThemePaletteCell
  /** OOXML prstDash preset; absent = solid */
  dash?: string
}

/** The color of the text and the six accents, in the ten columns of the theme grid */
export const SHAPE_STYLE_COLUMNS = [1, 4, 5, 6, 7, 8, 9]

/** Rows of outlined, tinted, solid and dashed ones; `grid` is the theme grid: the colors, then five shades */
export function shapeStyles(
  grid: readonly (readonly ThemePaletteCell[])[] | null,
): ShapeStylePreset[] {
  if (!grid || grid.length < 6) return []
  const at = (row: number, column: number) => grid[row]![column]!
  const ground = at(0, 0)
  const rows: Array<(column: number) => ShapeStylePreset> = [
    (c) => ({ fill: ground, stroke: at(0, c) }),
    // the lightest shade of an accent; the text color, nearly black, goes with a gray of the ground
    (c) => ({ fill: c === 1 ? at(1, 0) : at(1, c), stroke: at(0, c) }),
    (c) => ({ fill: at(0, c), stroke: at(c === 1 ? 1 : 5, c) }),
    (c) => ({ fill: ground, stroke: at(0, c), dash: 'dash' }),
  ]
  return rows.flatMap((row) => SHAPE_STYLE_COLUMNS.map(row))
}
