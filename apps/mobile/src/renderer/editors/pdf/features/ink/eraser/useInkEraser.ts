// The eraser's working part (spec S4 "S Pen button", S7, S12), shared by the [Eraser] tool's page
// surface and by the pens' side-button eraser: a press on a page is one gesture, each pointer
// move erases the stretch from the last point, and every stretch of the press folds into one undo
// step (`coalesceKey`). What a stretch removes is erasePlan.ts; this part reads the page's
// strokes and text markups as they are right now (not as of the last render: a fast pen moves
// many times between renders), dispatches, and says the notices once per press (a memo kept a
// highlight, an op was refused) or once per document (another app's handwriting is redrawn).
import { isInkEngineReady } from '@genoffice/ink-engine'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { copyInkTiming } from '../../../../../../../../pdf/src/renderer/ink/ink-group'
import type { PdfFeatureContext } from '../../../edit/types'
import { pageInkStrokes } from '../layer/inkItems'
import { useInkLayer } from '../layer/useInkLayer'
import { markupsWithMemo, planInkErase, type EraserOptions } from './erasePlan'
import { loadSavedMarkups, savedMarkupsOf } from './savedMarkups'

/** One press of the eraser on a page. */
export interface InkEraseGesture {
  readonly key: string
  readonly pageIndex: number
  readonly options: EraserOptions
  /** The last trail point, PDF user space. */
  last: [number, number] | null
  toldMemo: boolean
  toldRefused: boolean
}

export interface InkEraser {
  /** Starts a press on a page; reads what the page holds when that is not known yet. */
  begin(pageIndex: number, options: EraserOptions): InkEraseGesture
  /**
   * Erases from the last point of the press through the points `xy` ([x, y, …], PDF user space;
   * a pen move brings several); `radius` in PDF units.
   */
  eraseTo(gesture: InkEraseGesture, xy: readonly number[], radius: number): void
  /** Reads the saved strokes and text markups of pages the eraser may touch. */
  prepare(pages: readonly number[]): void
}

let gestureSeq = 0

export function useInkEraser(ctx: PdfFeatureContext): InkEraser {
  const layer = useInkLayer(ctx)
  // the latest context and layer for pointer handlers that outlive a render
  const ctxRef = useRef(ctx)
  const layerRef = useRef(layer)
  useLayoutEffect(() => {
    ctxRef.current = ctx
    layerRef.current = layer
  })

  const prepare = useCallback((pages: readonly number[]) => {
    const { model } = ctxRef.current
    layerRef.current.readSaved(pages)
    for (const page of pages) void loadSavedMarkups(model, page)
  }, [])

  const begin = useCallback(
    (pageIndex: number, options: EraserOptions): InkEraseGesture => {
      prepare([pageIndex])
      gestureSeq += 1
      return {
        key: `pdf-ink-erase-${gestureSeq}`,
        pageIndex,
        options,
        last: null,
        toldMemo: false,
        toldRefused: false,
      }
    },
    [prepare],
  )

  const eraseTo = useCallback((g: InkEraseGesture, xy: readonly number[], radius: number) => {
    const current = ctxRef.current
    if (!current.editing || !isInkEngineReady() || xy.length < 2) return
    const trail = g.last ? [g.last[0], g.last[1], radius] : []
    for (let i = 0; i + 1 < xy.length; i += 2) trail.push(xy[i]!, xy[i + 1]!, radius)
    g.last = [xy[xy.length - 2]!, xy[xy.length - 1]!]
    const { services, model } = current
    const edits = services.getEdits()
    const items = pageInkStrokes({
      pageIndex: g.pageIndex,
      drawings: edits.drawings,
      saved: layerRef.current.savedOn(g.pageIndex),
      annotDeletes: edits.annotDeletes,
      annotMoves: edits.annotMoves,
    })
    const read = savedMarkupsOf(model, g.pageIndex)
    const deleted = new Set(edits.annotDeletes.map((d) => d.annot.objNum))
    const savedMarkups = (read?.markups ?? []).filter((m) => !deleted.has(m.objNum))
    const plan = planInkErase(
      {
        pageIndex: g.pageIndex,
        items,
        drawings: edits.drawings,
        markups: edits.markups,
        savedMarkups,
        annotMoves: edits.annotMoves ?? [],
        memo: markupsWithMemo(edits, g.pageIndex, savedMarkups, read?.notes ?? []),
      },
      trail,
      g.options,
    )
    if (plan.skippedMemo && !g.toldMemo) {
      g.toldMemo = true
      services.showToast(current.t('pdfInkEraserMemoSkipped'))
    }
    if (plan.ops.length === 0) return
    const result = services.dispatch(plan.ops, { coalesceKey: g.key })
    if (result.failures.length > 0) {
      if (!g.toldRefused) {
        g.toldRefused = true
        services.showToast(current.t('pdfDrawRefused'))
      }
      return
    }
    for (const { from, to } of plan.replacedDrawings) copyInkTiming(from, to)
    if (plan.redrawsOthers) layerRef.current.noticeRedrawOthers()
  }, [])

  return useMemo(() => ({ begin, eraseTo, prepare }), [begin, eraseTo, prepare])
}
