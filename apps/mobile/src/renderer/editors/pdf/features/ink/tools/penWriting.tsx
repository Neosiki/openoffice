// Ink tool module "penWriting" (T12 fills it): [Pen] with the chosen slot, and the pen menu's
// shapes. For now it hands the pen to the existing draw layer (features/draw/DrawPageLayer.tsx):
// a stroke or the picked shape in the slot's color and width, written through the PC
// `addDrawing` op. T12 replaces `legacyDraw` with its own writing layer (pressure, smoothing,
// dots, shape snap) and the hint below stays.
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

/** localStorage key: the "one finger draws, two fingers move" notice was shown (device only). */
export const PEN_FIRST_HINT_KEY = 'ieum.mobile.pdf.penFirstHint'

/** True the first time on this device; remembers that it was asked. */
function takeFirstHint(): boolean {
  try {
    const store = typeof window !== 'undefined' ? window.localStorage : null
    if (!store || store.getItem(PEN_FIRST_HINT_KEY)) return false
    store.setItem(PEN_FIRST_HINT_KEY, '1')
    return true
  } catch {
    return false
  }
}

function usePenWriting(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'pen'
  const { preset, shape } = ctx.ink
  return {
    legacyDraw: on ? { tool: shape ?? 'ink', color: preset.color, width: preset.width } : undefined,
    onToolPress: (active) => {
      if (active && takeFirstHint()) ctx.services.showToast(ctx.t('pdfDrawFirstHint'))
    },
  }
}

export const penWritingModule: InkToolModule = {
  id: 'penWriting',
  tool: 'pen',
  useTool: usePenWriting,
}
