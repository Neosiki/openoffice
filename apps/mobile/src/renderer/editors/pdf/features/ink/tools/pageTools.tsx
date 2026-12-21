// Ink tool module "pageTools" (T17 fills it): page margins and note pages (spec S11), reached
// from [⋯] → Organize pages. It may add `moreItems` and `stageExtras` (its sheets); hooking into
// the pages sheet itself is T17's call (features/pages). Empty for now.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function usePageTools(_ctx: PdfFeatureContext): InkToolChrome {
  return NOTHING
}

export const pageToolsModule: InkToolModule = {
  id: 'pageTools',
  tool: null,
  useTool: usePageTools,
}
