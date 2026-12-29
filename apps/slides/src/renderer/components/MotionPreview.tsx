/**
 * What the Transitions and Animations tabs play over the slide being edited: the slide's own
 * transition from the slide before it, played by what plays it in the show.
 */
import React, { useEffect, useRef } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { ShapeKey, TransitionInfo } from '../../shared/ipc'
import { usePageTurn } from '../show-turn'
import { AnimatedSlideStage } from './AnimatedSlide'
import { MorphStage, morphOption } from './MorphStage'
import { needsParts, snapshotStage, TransitionCanvas } from './TransitionCanvas'

const NO_STATES = new Map()

export interface TransitionPreview {
  nonce: number
  transition: Pick<TransitionInfo, 'kind' | 'variant' | 'durationMs'>
  /** the slide before, which the first one has none of */
  from: RenderSlide | null
  to: RenderSlide
  fromKeys: ShapeKey[]
  toKeys: ShapeKey[]
}

export function TransitionPreviewOverlay({
  preview,
  images,
  onDone,
}: {
  preview: TransitionPreview
  images: Map<string, HTMLImageElement>
  onDone: () => void
}) {
  const { from, to, transition } = preview
  const { turn, entering, stageRef, leftRef, go, finish } = usePageTurn(0)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  // the slide before is on the stage for a frame, so that the turn can take its picture
  useEffect(() => {
    const raf = requestAnimationFrame(() => go({ to: 1, from: from ? 0 : null, transition }))
    return () => cancelAnimationFrame(raf)
    // one run per mount: the parent remounts it (key) for every preview
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (turn.nonce > 0 && !entering) doneRef.current()
  }, [turn.nonce, entering])

  const width = to.widthPx
  return (
    <div className="anim-preview-overlay" onClick={() => finish()}>
      {turn.play?.kind === 'morph' && from ? (
        <MorphStage
          from={from}
          to={to}
          fromKeys={preview.fromKeys}
          toKeys={preview.toKeys}
          images={images}
          width={width}
          durationMs={turn.play.durationMs}
          option={morphOption(turn.play.variant)}
          onDone={() => finish()}
        />
      ) : (
        <>
          <AnimatedSlideStage
            slide={turn.nonce === 0 && from ? from : to}
            images={images}
            width={width}
            states={NO_STATES}
            stageRef={(st) => (stageRef.current = st)}
          />
          {turn.play && (
            <TransitionCanvas
              play={turn.play}
              prev={leftRef.current}
              nextFrame={() => snapshotStage(stageRef.current, needsParts(turn.play?.kind))}
              width={width}
              height={to.heightPx}
              onDone={() => finish()}
            />
          )}
        </>
      )}
    </div>
  )
}
