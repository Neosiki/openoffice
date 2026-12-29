/**
 * The page transitions as PowerPoint for Windows plays them: every transition with every Effect
 * Option was exported from it as a video and compared frame by frame, so that a deck rehearsed in
 * one program looks and lasts the same in the other. drawTransition asks here first; what was not
 * measured (the cloth, shard and paper ones, Ferris Wheel, a plain Cut) is drawn by the code taken
 * from upstream, which is left as it came.
 */
import type { TransitionKind, TransitionVariant } from '../../shared/ipc'
import {
  defaultTransitionVariant,
  transitionVariantsOf,
  type PlayedKind,
} from '../transition-options'
import { grid, paintMesh } from './mesh-transitions'
import { drawQuad, scratchFor, type Quad } from './spatial-transitions'
import { along, clamp, quad, settle, smooth } from './windows-curves'
import { HANDS, MASKS, STOPS, type Mask } from './windows-masks'
import { CAMERA, floorOf, inFloor, windowsScene } from './windows-scenes'

type Img = CanvasImageSource

interface Frame {
  ctx: CanvasRenderingContext2D
  prev: Img
  next: Img
  v: TransitionVariant
  /** the time played, 0..1 */
  u: number
  w: number
  h: number
  /**
   * The pages' backgrounds on their own; `prev` and `next` are then what is on them, for the
   * kinds that treat the two apart.
   */
  backdrop: { prev: Img; next: Img } | null
}

/** The backgrounds of the two pages in their place, one coming through the other. */
function hold({ ctx, backdrop }: Frame, mix: number): void {
  if (!backdrop) return
  ctx.save()
  ctx.globalAlpha = 1
  ctx.drawImage(backdrop.prev, 0, 0)
  ctx.globalAlpha = clamp(mix)
  ctx.drawImage(backdrop.next, 0, 0)
  ctx.restore()
}

function black({ ctx, w, h }: Frame): void {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
}

function drawFade(f: Frame): void {
  const { ctx, prev, next, v, u } = f
  if (v === 'throughBlack') {
    black(f)
    ctx.globalAlpha = u < 0.5 ? 1 - smooth(2 * u) : smooth(2 * u - 1)
    ctx.drawImage(u < 0.5 ? prev : next, 0, 0)
    return
  }
  ctx.drawImage(prev, 0, 0)
  ctx.globalAlpha = smooth(u)
  ctx.drawImage(next, 0, 0)
}

/** Flash: light pours over the page left, holds, and drains off the page entered. */
function drawFlash({ ctx, prev, next, u, w, h }: Frame): void {
  ctx.drawImage(u < 0.26 ? prev : next, 0, 0)
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = clamp(Math.min(u / 0.12, (0.87 - u) / 0.46))
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
}

/** Unit steps to where a page coming from a side or a corner starts. */
const TOWARD: Partial<Record<TransitionVariant, [number, number]>> = {
  fromBottom: [0, 1],
  fromTop: [0, -1],
  fromLeft: [-1, 0],
  fromRight: [1, 0],
  fromTopRight: [1, -1],
  fromBottomRight: [1, 1],
  fromTopLeft: [-1, -1],
  fromBottomLeft: [-1, 1],
}

/** `img` put `far` of a page toward where the page entered comes from. */
function slide({ ctx, v, w, h }: Frame, img: Img, far: number): void {
  const [x, y] = TOWARD[v] ?? [0, 0]
  ctx.drawImage(img, x * far * w || 0, y * far * h || 0)
}

/** The page left is pushed out by the page entered: the same way, one page ahead. */
function push(f: Frame, p: number): void {
  slide(f, f.prev, -p)
  slide(f, f.next, 1 - p)
}

/** Pan: off quickly, half-way at a third of the time, and a long time settling. */
const PAN = [
  0, 0.023, 0.081, 0.158, 0.25, 0.345, 0.44, 0.528, 0.61, 0.685, 0.75, 0.806, 0.853, 0.893, 0.925,
  0.95, 0.97, 0.984, 0.994, 0.998, 1,
]

function drawPan(f: Frame): void {
  const p = along(PAN, f.u)
  hold(f, p)
  push(f, p)
}

/** Cover and Uncover; along a diagonal the page sets off at speed and is there sooner. */
const COVER = { straight: settle(12.5, 0.5), corner: settle(8.9, 0.205) }
const UNCOVER = { straight: settle(12, 0.5), corner: settle(22.5, 0.27) }

const course = ({ v }: Frame): 'straight' | 'corner' => {
  const [x, y] = TOWARD[v] ?? [0, 0]
  return x && y ? 'corner' : 'straight'
}

function drawCover(f: Frame): void {
  f.ctx.drawImage(f.prev, 0, 0)
  slide(f, f.next, 1 - COVER[course(f)](f.u))
}

function drawUncover(f: Frame): void {
  f.ctx.drawImage(f.next, 0, 0)
  slide(f, f.prev, -UNCOVER[course(f)](f.u))
}

/**
 * Comb: the page left goes in teeth, one to each side in turn, off the page entered lying still.
 * Horizontal has seven, from the bottom up; Vertical ten, all at once.
 */
function drawComb({ ctx, prev, next, v, u, w, h }: Frame): void {
  ctx.drawImage(next, 0, 0)
  const across = v !== 'vertical'
  const teeth = across ? 7 : 10
  const [size, travel] = across ? [h, w] : [w, h]
  for (let i = 0; i < teeth; i++) {
    const gone = across
      ? clamp((u - 0.02 - 0.0475 * i) / 0.63) ** 2
      : clamp((u - 0.167) / 0.47) ** 2
    if (gone >= 1) continue
    const k = across ? teeth - 1 - i : i
    const from = Math.round((k * size) / teeth)
    const wide = Math.round(((k + 1) * size) / teeth) - from
    // the lowest tooth goes to the right, the first of the upright ones to the top
    const off = gone * travel * ((i % 2 === 0) === across ? 1 : -1)
    if (across) ctx.drawImage(prev, 0, from, w, wide, off, from, w, wide)
    else ctx.drawImage(prev, from, 0, wide, h, from, off, wide, h)
  }
}

/** What Reveal leaves of a page `t` into its going, at `x` from the side that goes first. */
const left = (t: number, x: number) => 1 - smooth(clamp(2.38 * t - 0.27 * x))

/**
 * Reveal: the page left goes, one side first, and then the page entered comes, the other side
 * first; meanwhile each is drawn out sideways a little, by its left edge and by its right.
 */
function drawReveal(f: Frame): void {
  const { ctx, prev, next, v, u, w, h, backdrop } = f
  const dark = v === 'throughBlackFromRight' || v === 'throughBlackFromLeft'
  const fromLeft = v === 'smoothlyFromLeft' || v === 'throughBlackFromLeft'
  if (backdrop && !dark) hold(f, smooth(u))
  else black(f)
  const going = (pages: Img[], t: number, holdsRight: boolean) => {
    if (left(t, 1) <= 0) return
    const layer = scratchFor(ctx, w, h)
    const to = layer ?? ctx
    const size = 1 + 0.066 * t
    to.save()
    if (!layer) to.globalAlpha = left(t, 0.5)
    to.transform(size, 0, 0, 1, holdsRight ? w * (1 - size) : 0, 0)
    for (const page of pages) to.drawImage(page, 0, 0)
    to.restore()
    if (!layer) return
    const g = layer.createLinearGradient(fromLeft ? w : 0, 0, fromLeft ? 0 : w, 0)
    for (let i = 0; i <= STOPS; i++)
      g.addColorStop(i / STOPS, `rgba(0,0,0,${left(t, i / STOPS).toFixed(4)})`)
    layer.save()
    layer.globalCompositeOperation = 'destination-in'
    layer.fillStyle = g
    layer.fillRect(0, 0, w, h)
    layer.restore()
    ctx.drawImage(layer.canvas, 0, 0)
  }
  // through black the background darkens with what is on it
  going(backdrop && dark ? [backdrop.prev, prev] : [prev], u, true)
  going(backdrop && dark ? [backdrop.next, next] : [next], 1 - u, false)
}

type Lean = { foot: readonly number[]; head: readonly number[] }

/**
 * Fall Over: the page left is a sheet standing on the foot of the slide that falls away backwards,
 * one side leading. Degrees each side leans at its foot and at its head, every tenth of the time.
 */
const FALL: { leading: Lean; trailing: Lean; lasts: number; rows: number } = {
  leading: {
    foot: [0, 4.6, 7.3, 10.4, 17, 28.2, 48.7, 77.3, 121, 170],
    head: [0, 0.5, 1, 1.9, 3.9, 8.5, 16.6, 38, 60, 95],
  },
  trailing: {
    foot: [0, 0.4, 0.9, 3.7, 8.7, 17.8, 34.8, 62, 98.5, 140],
    head: [0, 0, 0, 0.5, 1.4, 3.1, 8.7, 26.5, 57, 95],
  },
  lasts: 0.9,
  rows: 16,
}

function drawFall({ ctx, prev, next, v, u, w, h }: Frame): void {
  if (u <= 0) {
    ctx.drawImage(prev, 0, 0)
    return
  }
  ctx.drawImage(next, 0, 0)
  if (u >= FALL.lasts) return
  const { rows } = FALL
  const step = h / rows
  /** One side of the sheet from its foot up: how far down the screen and toward the viewer. */
  const edge = (side: Lean) => {
    const foot = (along(side.foot, u / FALL.lasts) * Math.PI) / 180
    const head = (along(side.head, u / FALL.lasts) * Math.PI) / 180
    const points = [{ y: h, z: 0, lean: foot }]
    for (let i = 0; i < rows; i++) {
      const { y, z } = points[i]!
      const lean = foot + ((head - foot) * (i + 0.5)) / rows
      points.push({ y: y - step * Math.cos(lean), z: z - step * Math.sin(lean), lean })
    }
    return points
  }
  const [first, last] =
    v === 'right'
      ? [edge(FALL.trailing), edge(FALL.leading)]
      : [edge(FALL.leading), edge(FALL.trailing)]
  const across = 8
  const m = grid(
    Array.from({ length: across + 1 }, (_, i) => (i * w) / across),
    Array.from({ length: rows + 1 }, (_, j) => j * step),
  )
  m.v.forEach((p, k) => {
    const up = rows - Math.floor(k / (across + 1))
    const t = p.sx / w
    p.y = first[up]!.y * (1 - t) + last[up]!.y * t
    p.z = first[up]!.z * (1 - t) + last[up]!.z * t
  })
  // the farther a row leans the darker it gets
  m.tris.forEach((face, k) => {
    const up = rows - Math.floor(k / (2 * across))
    face.dim = 0.4 * (1 - Math.cos((first[up]!.lean + last[up]!.lean) / 2))
  })
  paintMesh(ctx, prev, m, w, h)
}

const FLAT: Partial<Record<TransitionKind, (f: Frame) => void>> = {
  fade: drawFade,
  flash: drawFlash,
  push: (f) => push(f, quad(f.u)),
  pan: drawPan,
  cover: drawCover,
  pull: drawUncover,
  comb: drawComb,
  reveal: drawReveal,
  fallOver: drawFall,
}

/** The page entered over the page left, through a mask. */
function drawThrough(f: Frame, mask: Mask): void {
  const { ctx, prev, next, v, u, w, h } = f
  ctx.drawImage(prev, 0, 0)
  if (u <= 0) return
  const layer = u < 1 ? scratchFor(ctx, w, h) : null
  if (!layer) {
    // over, or nowhere to put it together: the page itself, coming through evenly
    ctx.globalAlpha = smooth(u)
    ctx.drawImage(next, 0, 0)
    return
  }
  layer.save()
  layer.globalAlpha = 1
  layer.globalCompositeOperation = 'source-over'
  mask(layer, v, u, w, h)
  layer.restore()
  layer.save()
  layer.globalCompositeOperation = 'source-in'
  layer.drawImage(next, 0, 0)
  layer.restore()
  ctx.drawImage(layer.canvas, 0, 0)
}

/** Kinds that hold the pages' backgrounds and move only the cards of what is on them. */
const HELD: ReadonlySet<TransitionKind> = new Set([
  'conveyor',
  'rotate',
  'window',
  'orbit',
  'flyThrough',
])
/** From this many cards on they are small, and are cut in fewer pieces each. */
const MANY = 4

function drawCards(f: Frame, kind: TransitionKind, cards: Quad[]): void {
  const { ctx, prev, next, u, w, h } = f
  if (f.backdrop && HELD.has(kind)) hold(f, smooth(u))
  else black(f)
  const detail = cards.length < MANY ? h : h / 2
  for (const q of cards) {
    const page = q.page === 'prev' ? prev : next
    const floor = kind === 'gallery' ? floorOf(page, w, h) : null
    if (floor) drawQuad(ctx, floor, inFloor(q), CAMERA, w, h)
    drawQuad(ctx, page, q, CAMERA, w, h, detail)
  }
}

/** The choice the slide sets, or the kind's first when it sets none or one the kind does not have. */
function played(kind: PlayedKind, variant: TransitionVariant | null): TransitionVariant {
  const has =
    variant &&
    (transitionVariantsOf(kind).includes(variant) || (kind === 'clock' && HANDS[variant] != null))
  return has ? variant : (defaultTransitionVariant(kind) ?? 'plain')
}

/**
 * Draws the frame `time` (0..1) into the transition and says so, or leaves it to the caller
 * untouched. The arguments are drawTransition's.
 */
export function drawAsWindows(
  ctx: CanvasRenderingContext2D,
  prev: Img,
  next: Img,
  kind: PlayedKind,
  variant: TransitionVariant | null,
  time: number,
  w: number,
  h: number,
  backdrop: Frame['backdrop'] = null,
): boolean {
  const u = clamp(time)
  const f: Frame = { ctx, prev, next, v: played(kind, variant), u, w, h, backdrop }
  const flat = FLAT[kind]
  const mask = MASKS[kind]
  const cards = flat || mask ? null : windowsScene(kind, f.v, u, w / h)
  if (!flat && !mask && !cards) return false
  ctx.save()
  ctx.globalAlpha = 1
  if (flat) flat(f)
  else if (mask) drawThrough(f, mask)
  else if (cards) drawCards(f, kind, cards)
  ctx.restore()
  return true
}
