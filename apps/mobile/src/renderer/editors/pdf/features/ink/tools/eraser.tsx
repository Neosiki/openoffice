// Ink tool module "eraser": [Eraser] (spec S7, S12). Each page gets the eraser's surface
// (features/ink/eraser): pen strokes, shapes, hand highlighter strokes and text highlights the
// pen goes over are erased, pending or saved, one press being one undo step; saved ones vanish
// from the page at once (the frame hides them from the page bitmap). The window ([Eraser]
// pressed again) chooses whole strokes or parts and what to take, remembered on this device.
// The pens' side-button eraser uses the same eraser (layer/useInkWriting.tsx).
import '../eraser/eraser.css'
import { useCallback, useState } from 'react'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import { fingerDrawsWith } from '../../../../shared/penInput'
import { EraserPanel } from '../eraser/EraserPanel'
import type { EraserOptions } from '../eraser/erasePlan'
import { loadEraserOptions, saveEraserOptions } from '../eraser/eraserPrefs'
import { InkEraseLayer } from '../eraser/InkEraseLayer'
import { useInkEraser } from '../eraser/useInkEraser'
import { useInkEngine } from '../layer/useInkWriting'
import type { InkToolChrome, InkToolModule } from '../types'

function useEraser(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'eraser'
  useInkEngine(on)
  const eraser = useInkEraser(ctx)
  const [options, setOptions] = useState<EraserOptions>(loadEraserOptions)
  const change = useCallback((next: EraserOptions) => {
    setOptions(next)
    saveEraserOptions(next)
  }, [])

  if (!on) return {}
  const { ink, edits, t } = ctx
  return {
    blocksTextSelection: true,
    renderPageOverlay: (page: PdfFeaturePage) =>
      edits.deleted.has(page.pageIndex) ? null : (
        <InkEraseLayer
          page={page}
          eraser={eraser}
          options={options}
          fingerErases={fingerDrawsWith(ink.penPrefs)}
          router={ink.router}
        />
      ),
    toolPanel: <EraserPanel t={t} options={options} onChange={change} />,
  }
}

export const eraserModule: InkToolModule = { id: 'eraser', tool: 'eraser', useTool: useEraser }
