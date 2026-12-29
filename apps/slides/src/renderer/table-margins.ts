/** Cell margins: PowerPoint's presets, and which of them the cells picked have. */
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { CellMargins } from './table-commands'

const IN = 914400
const all = (v: number): CellMargins => ({ l: v, r: v, t: v, b: v })
/** What a cell has whose file says nothing */
const NORMAL: CellMargins = { l: 91440, r: 91440, t: 45720, b: 45720 }

/** null takes away what the file says, which is Normal */
export const MARGIN_PRESETS = [
  ['normal', 'ribbonBulletHangNormal', null],
  ['none', 'ribbonNone', all(0)],
  ['narrow', 'ribbonBulletHangNarrow', { ...NORMAL, l: 45720, r: 45720 }],
  ['wide', 'ribbonBulletHangWide', all(0.15 * IN)],
] as const
export type MarginPreset = (typeof MARGIN_PRESETS)[number][0]

type Cells = ReadonlyArray<Pick<TableRenderNode['cells'][number], 'text'>>
const SIDES = ['l', 'r', 't', 'b'] as const

/** Each margin in EMU where the cells agree on it, else null */
export function cellMarginsOf(
  cells: Cells,
  scale: number,
): Record<keyof CellMargins, number | null> {
  const side = (k: keyof CellMargins): number | null => {
    const values = cells.map((c) => (c.text ? (c.text.insets[k] / scale) * 9525 : NORMAL[k]))
    // a length that was px in between comes back within a hair of what the file says
    const same = values.every((v) => Math.abs(v - values[0]!) < 20)
    return values.length && same ? Math.round(values[0]!) : null
  }
  return { l: side('l'), r: side('r'), t: side('t'), b: side('b') }
}

/** The preset all of the cells have their margins by; null when they differ or have others */
export function marginPresetOf(cells: Cells, scale: number): MarginPreset | null {
  const now = cellMarginsOf(cells, scale)
  const hit = MARGIN_PRESETS.find(([, , margins]) =>
    SIDES.every((k) => now[k] !== null && Math.abs(now[k] - (margins ?? NORMAL)[k]) < 20),
  )
  return hit?.[0] ?? null
}
