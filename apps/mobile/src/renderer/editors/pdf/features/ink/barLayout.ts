// Where each entry of the handwriting bar sits (the approved layout, docs/plans/mobile-pdf-ink.md):
// a tablet (840px and wider) has one row under the app bar; a phone has one bottom bar whose
// base row holds the six most used entries and [More tools], and whose fold-out row (inside the
// same bar) holds the rest.
import type { PdfToolId } from '../../edit/types'

/** One place in the bar: a pen slot, the pen menu, a tool, the bar's [⋯], or a divider. */
export type InkBarEntry =
  | { readonly kind: 'preset'; readonly index: number }
  | { readonly kind: 'penMenu' }
  | { readonly kind: 'tool'; readonly tool: Exclude<PdfToolId, 'pen'> }
  | { readonly kind: 'more' }
  | { readonly kind: 'separator' }

const preset = (index: number): InkBarEntry => ({ kind: 'preset', index })
const tool = (id: Exclude<PdfToolId, 'pen'>): InkBarEntry => ({ kind: 'tool', tool: id })

/** The tablet row: the scrolling part, then [Sign] and [⋯] kept at its end. */
export const INK_BAR_TABLET: {
  readonly items: readonly InkBarEntry[]
  readonly trailing: readonly InkBarEntry[]
} = {
  items: [
    preset(0),
    preset(1),
    preset(2),
    preset(3),
    { kind: 'penMenu' },
    { kind: 'separator' },
    tool('handHighlighter'),
    tool('highlighter'),
    tool('eraser'),
    tool('lasso'),
    tool('textbox'),
  ],
  trailing: [{ kind: 'separator' }, tool('sign'), { kind: 'more' }],
}

/** The phone bar's base row (then [More tools] at its end). */
export const INK_BAR_PHONE_BASE: readonly InkBarEntry[] = [
  preset(0),
  preset(1),
  tool('handHighlighter'),
  tool('eraser'),
  tool('lasso'),
  tool('textbox'),
]

/** The phone bar's fold-out row, shown above the base row inside the same bar. */
export const INK_BAR_PHONE_EXTRA: readonly InkBarEntry[] = [
  preset(2),
  preset(3),
  { kind: 'penMenu' },
  tool('highlighter'),
  tool('sign'),
  { kind: 'more' },
]

/** From this window width a tablet row shows names beside the tool icons (narrower: icons only). */
export const INK_BAR_NAMES_MIN_PX = 1000
