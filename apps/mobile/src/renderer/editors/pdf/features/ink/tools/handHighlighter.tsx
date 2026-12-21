// Ink tool module "handHighlighter" (T12 fills it): [Hand highlighter], a see-through stroke
// drawn by hand (spec S6), straight when held still or when the pen menu's "always straight"
// switch is on (`ctx.ink.settings.handHighlighterStraight`). Empty for now: the tool can be
// chosen in the bar and writes nothing yet.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useHandHighlighter(_ctx: PdfFeatureContext): InkToolChrome {
  return NOTHING
}

export const handHighlighterModule: InkToolModule = {
  id: 'handHighlighter',
  tool: 'handHighlighter',
  useTool: useHandHighlighter,
}
