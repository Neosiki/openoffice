// Ink tool module "handHighlighter": [Hand highlighter], a see-through stroke drawn by hand
// (spec S6) on the ink layer (features/ink/layer). It looks laid under the text (multiply) and
// does not get darker where one stroke crosses itself. A stroke held still at its end becomes a
// straight line; the pen menu's "always straight" switch makes every stroke straight. The color
// and width are the PC hand highlighter's first color and middle width until the tool gets its
// own window (no approved design yet).
import {
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_WIDTHS,
} from '../../../../../../../../pdf/src/renderer/ink/ink-prefs'
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkPenStyle } from '../layer/inkStroke'
import { useInkWriting } from '../layer/useInkWriting'
import type { InkToolChrome, InkToolModule } from '../types'

/** The hand highlighter's pen (document color: the PC highlighter palette). */
export const HAND_HIGHLIGHTER_PEN: InkPenStyle = {
  tool: 'highlighter',
  color: HIGHLIGHTER_COLORS[0]!.rgb,
  width: HIGHLIGHTER_WIDTHS[1],
}

function useHandHighlighter(ctx: PdfFeatureContext): InkToolChrome {
  return useInkWriting(ctx, {
    tool: 'handHighlighter',
    pen: HAND_HIGHLIGHTER_PEN,
    shapeSnap: false,
    straight: ctx.ink.settings.handHighlighterStraight ? 'always' : 'hold',
  })
}

export const handHighlighterModule: InkToolModule = {
  id: 'handHighlighter',
  tool: 'handHighlighter',
  useTool: useHandHighlighter,
}
