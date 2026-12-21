// Ink tool module "lasso" (T14 fills it): [Lasso] (spec S8) — select by a loop, move, resize,
// rotate, recolor, delete, copy, cut and paste. Empty for now: the tool can be chosen in the
// bar and does nothing yet.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useLasso(_ctx: PdfFeatureContext): InkToolChrome {
  return NOTHING
}

export const lassoModule: InkToolModule = { id: 'lasso', tool: 'lasso', useTool: useLasso }
