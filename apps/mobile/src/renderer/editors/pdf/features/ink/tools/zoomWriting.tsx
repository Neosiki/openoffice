// Ink tool module "zoomWriting" (T16 fills it): [Zoom writing] from the pen menu (spec S10) — a
// box on the page and a writing strip under it. The pen menu sets `ctx.ink.zoomWriting` to
// true; this module shows the strip while it is true and calls `ctx.ink.setZoomWriting(false)`
// to close it. Empty for now.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useZoomWriting(_ctx: PdfFeatureContext): InkToolChrome {
  return NOTHING
}

export const zoomWritingModule: InkToolModule = {
  id: 'zoomWriting',
  tool: null,
  useTool: useZoomWriting,
}
