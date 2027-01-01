/**
 * The 3D model picked: how it is turned, looked at and framed. The model is drawn here
 * (model3d/scene.ts) and the main process keeps the view and the drawing in the deck, as PowerPoint
 * does. App hands `ribbon` to the ribbon, lays `overlay` over the slide, and shows `slide`, in which
 * a model that is being turned gives way to its live drawing.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { glbBounds } from '@genoffice/pptx-engine/glb-bounds'
import { model3dFraming, type Model3dRotation } from '@genoffice/pptx-engine/model3d'
import {
  fittedFrame,
  resetView,
  type FrameSize,
  type Model3dView,
} from '@genoffice/pptx-engine/model3d-view'
import type { PictureRenderNode, RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { Model3dState } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { t } from './i18n/locale'
import { bytesToBase64 } from './insert-actions'
import { Model3dOverlay } from './model3d/Model3dOverlay'
import { loadModel, renderingSize, type ModelView } from './model3d/scene'

export type Model3dNode = PictureRenderNode & { model3d: Model3dRotation }

export interface Model3dRibbon {
  rot: Model3dRotation
  sourceId: string
  /** the model is moved and zoomed in its frame by hand */
  panning: boolean
  turnTo: (rot: Model3dRotation) => void
  /** `size`: the frame as a new model has it too */
  reset: (size: boolean) => void
  togglePan: () => void
  box: { w: number; h: number }
  scale: number
  setSize: (size: { w: number; h: number }) => void
}

/** A model that is loaded, with the view and the frame it has in the deck */
export interface OpenModel {
  model: ModelView
  state: Model3dState
  cameraZ: number
}

/** The frame a view needs: the one it has, or one that holds the model again, about the same middle */
export function frameFor(open: OpenModel, view: Model3dView): Model3dState['frame'] {
  const { frame } = open.state
  const fit: FrameSize | null = fittedFrame(open.model.points, view)
  if (!fit) return frame
  return {
    x: Math.round(frame.x + (frame.cx - fit.cx) / 2),
    y: Math.round(frame.y + (frame.cy - fit.cy) / 2),
    ...fit,
  }
}

/** The new drawing has been put on the slide: only then may the live one go. */
async function shown(node: RenderNode | undefined): Promise<void> {
  if (node?.type !== 'picture' || !node.dataUrl) return
  const image = new Image()
  image.src = node.dataUrl
  await image.decode().catch(() => undefined)
  for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done))
}

export function useModel3d({
  ctxRef,
  view: { slide, current, node },
  onTransform,
}: {
  ctxRef: { readonly current: ActionCtx }
  view: { slide: RenderSlide | null; current: number; node: Model3dNode | null }
  onTransform: (sourceId: string, box: PictureRenderNode['box']) => unknown
}): {
  ribbon: Model3dRibbon | null
  overlay: ReactNode
  slide: RenderSlide | null
  /** The frame was pulled out of shape: the model is drawn anew in it, not stretched. */
  redraw: (sourceId: string) => void
} {
  const sourceId = node?.sourceId ?? null
  const [live, setLive] = useState(false)
  const [panning, setPanning] = useState(false)
  const loadedRef = useRef<Promise<ModelView & { cameraZ: number }> | null>(null)
  const lastRef = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    setPanning(false)
    return () => {
      void loadedRef.current?.then((model) => model.dispose()).catch(() => undefined)
      loadedRef.current = null
      setLive(false)
    }
  }, [sourceId, current])

  /** The model as it is in the deck now; read on the first use, and kept while it is picked. */
  const open = useCallback(async (): Promise<OpenModel | null> => {
    if (!sourceId) return null
    try {
      const loading = (loadedRef.current ??= window.slidesApi
        .getModel3dData(current, sourceId)
        .then(async (bytes) => {
          if (!bytes) throw new Error('no model')
          const model = await loadModel(bytes)
          return Object.assign(model, { cameraZ: model3dFraming(glbBounds(bytes)).cameraZ })
        }))
      const model = await loading
      const state = await window.slidesApi.getModel3dState(current, sourceId)
      if (!state || loadedRef.current !== loading) return null
      return { model, state, cameraZ: model.cameraZ }
    } catch {
      loadedRef.current = null
      ctxRef.current.setStatus(t('appStatusModel3dNoPreview'))
      return null
    }
  }, [ctxRef, current, sourceId])

  /** Draws the model at `view` and keeps both; one step to undo. */
  const store = useCallback(
    async (opened: OpenModel, view: Model3dView, reshaped = false): Promise<void> => {
      const slideNow = ctxRef.current.slide
      if (!sourceId || !slideNow) return
      const frame = reshaped ? opened.state.frame : frameFor(opened, view)
      const px = slideNow.widthPx / opened.state.slideWidth
      const size = renderingSize(frame.cx * px, frame.cy * px)
      const png = await opened.model.png(view, frame, size.width, size.height)
      const updated = await window.slidesApi.setModel3dView({
        slideIndex: current,
        sourceId,
        rot: view.rot,
        camera: view.camera,
        viewport: view.viewport,
        frame,
        posterBase64: bytesToBase64(png),
        ...(reshaped ? { sameStep: true } : {}),
      })
      if (!updated) return
      ctxRef.current.applySlide(current, updated)
      await shown(updated.nodes.find((n) => n.sourceId === sourceId))
    },
    [ctxRef, current, sourceId],
  )

  /** One change after the other: each starts from what the last one left. */
  const change = useCallback(
    (next: (opened: OpenModel) => Model3dView, reshaped = false): void => {
      lastRef.current = lastRef.current
        .then(async () => {
          const opened = await open()
          if (opened) await store(opened, next(opened), reshaped)
        })
        .catch(() => ctxRef.current.setStatus(t('appStatusModel3dNoPreview')))
    },
    [ctxRef, open, store],
  )

  const ribbon = useMemo<Model3dRibbon | null>(
    () =>
      node && {
        rot: node.model3d,
        sourceId: node.sourceId,
        panning,
        turnTo: (rot) => change(({ state }) => ({ ...state.view, rot })),
        reset: (size) =>
          change(({ state, cameraZ }) =>
            resetView(state.view, state.frame, cameraZ, size ? state.newViewport : undefined),
          ),
        togglePan: () => setPanning((on) => !on),
        box: node.box,
        scale: slide?.scale ?? 1,
        setSize: (size) => void onTransform(node.sourceId, { ...node.box, ...size }),
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onTransform is App's own, new with the slide
    [node, slide, panning, change],
  )

  const shownSlide = useMemo(
    () =>
      live && slide && sourceId
        ? {
            ...slide,
            nodes: slide.nodes.map((n) => (n.sourceId === sourceId ? { ...n, opacity: 0 } : n)),
          }
        : slide,
    [live, slide, sourceId],
  )

  const redraw = useCallback(
    (id: string) => {
      if (id === sourceId) change(({ state }) => state.view, true)
    },
    [sourceId, change],
  )

  return {
    ribbon,
    redraw,
    slide: shownSlide as RenderSlide | null,
    overlay: node && slide && (
      <Model3dOverlay
        key={`${current}/${node.sourceId}`}
        node={node}
        slideWidthPx={slide.widthPx}
        panning={panning}
        onPanEnd={() => setPanning(false)}
        open={open}
        store={store}
        onLive={setLive}
      />
    ),
  }
}
