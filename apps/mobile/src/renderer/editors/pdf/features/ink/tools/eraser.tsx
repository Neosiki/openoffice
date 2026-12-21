// Ink tool module "eraser" (T13 fills it): [Eraser] (spec S7) — whole strokes or parts, all /
// pens only / highlighters only, saved annotations through the T5 ops, its window as
// `toolPanel`. For now it hands the eraser to the existing draw layer, which removes drawings
// not saved yet, and says so when chosen.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

function useEraser(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'eraser'
  const { preset } = ctx.ink
  return {
    legacyDraw: on ? { tool: 'eraser', color: preset.color, width: preset.width } : undefined,
    onToolPress: (active) => {
      // the eraser cannot reach drawings already in the file yet
      if (active) ctx.services.showToast(ctx.t('pdfDrawEraserHint'))
    },
  }
}

export const eraserModule: InkToolModule = { id: 'eraser', tool: 'eraser', useTool: useEraser }
