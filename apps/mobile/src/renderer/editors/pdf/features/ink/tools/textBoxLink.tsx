// Ink tool module "textBoxLink" (T15 fills it): new text written with [Text box] becomes an
// annotation text box (FreeText), and saved ones open to move and change (spec S9). [Text box]
// itself is answered by the text feature (features/text), which keeps editing the document's
// own text; this module is where the annotation side joins it. It is called with the draw
// feature's context, so it watches `ctx.activeTool === 'textbox'` itself (the bar's press goes to
// the text feature's `onToolPress`). Empty for now.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useTextBoxLink(_ctx: PdfFeatureContext): InkToolChrome {
  return NOTHING
}

export const textBoxLinkModule: InkToolModule = {
  id: 'textBoxLink',
  tool: 'textbox',
  useTool: useTextBoxLink,
}
