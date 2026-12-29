/**
 * The gallery picture of a transition: a small page part way through it, drawn by the very code
 * that plays it. It is a mask (what is drawn is its opacity), so that the ribbon fills it with
 * its own ink in either theme and in the state its button is in.
 */
import type { TransitionKind } from '../shared/ipc'
import { defaultTransitionVariant } from './transition-options'
import { drawTransition } from './video-export/transitions'

/** Size of the picture in CSS px; it is drawn at twice that. */
export const TRANSITION_PICTURE = { w: 32, h: 22 } as const

/** Where in a transition its picture is taken, for the ones that say little half way. */
const MOMENT: Partial<Record<TransitionKind, number>> = {
  fade: 0.72,
  reveal: 0.78,
  flash: 0.74,
  clock: 0.38,
  blinds: 0.42,
  fallOver: 0.66,
  flip: 0.36,
  switch: 0.4,
  honeycomb: 0.3,
  vortex: 0.28,
  ripple: 0.4,
  ferrisWheel: 0.3,
  prestige: 0.42,
  drape: 0.45,
  shred: 0.38,
  curtains: 0.4,
  orbit: 0.42,
  crush: 0.35,
  comb: 0.4,
}

/** Greys the pages are drawn in; a transition's own black (behind turning pages) is no ink at all. */
const LEFT = { page: 46, lines: 132 }
const ENTERED = { page: 176, lines: 84 }

const grey = (v: number) => `rgb(${v}, ${v}, ${v})`

function page(w: number, h: number, { page: paper, lines }: typeof LEFT): HTMLCanvasElement {
  const canvas = sheet(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = grey(paper)
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = grey(lines)
  ctx.fillRect(w * 0.14, h * 0.2, w * 0.46, h * 0.16)
  ctx.fillRect(w * 0.14, h * 0.5, w * 0.72, h * 0.1)
  ctx.fillRect(w * 0.14, h * 0.7, w * 0.58, h * 0.1)
  return canvas
}

function sheet(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}

/** Morph, which moves what is on the page: one shape between where it was and where it goes. */
function drawMorph(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = grey(LEFT.page)
  ctx.fillRect(0, 0, w, h)
  const step = (x: number, y: number, size: number, ink: number, round: number) => {
    ctx.fillStyle = grey(ink)
    ctx.beginPath()
    ctx.roundRect(w * x, h * y, h * size, h * size, h * size * round)
    ctx.fill()
  }
  step(0.1, 0.16, 0.3, 90, 0)
  step(0.3, 0.26, 0.4, 130, 0.25)
  step(0.54, 0.3, 0.54, 215, 0.5)
}

const pictures = new Map<TransitionKind, string>()

/** The picture as a data URL; '' where it cannot be drawn. */
export function transitionPicture(kind: TransitionKind): string {
  const kept = pictures.get(kind)
  if (kept != null) return kept
  let url = ''
  try {
    const w = TRANSITION_PICTURE.w * 2
    const h = TRANSITION_PICTURE.h * 2
    const canvas = sheet(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      if (kind === 'morph') drawMorph(ctx, w, h)
      else if (kind !== 'none' && kind !== 'random') {
        drawTransition(
          ctx,
          page(w, h, LEFT),
          page(w, h, ENTERED),
          kind,
          MOMENT[kind] ?? 0.5,
          w,
          h,
          defaultTransitionVariant(kind),
        )
      }
      const ink = ctx.getImageData(0, 0, w, h)
      for (let i = 0; i < ink.data.length; i += 4) {
        ink.data[i + 3] = Math.round((ink.data[i]! * ink.data[i + 3]!) / 255)
        ink.data.fill(0, i, i + 3)
      }
      ctx.putImageData(ink, 0, 0)
      url = canvas.toDataURL()
    }
  } catch {
    // no canvas here (a test, a lost context): the button keeps its name
  }
  pictures.set(kind, url)
  return url
}
