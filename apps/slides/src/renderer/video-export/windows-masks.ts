/**
 * The soft-edged transitions of PowerPoint for Windows: the page entered comes through over the
 * page left, more of it here than there. A mask paints how much shows, as opacity, on an empty
 * canvas of the frame's size; windows-transitions.ts lays the page through it.
 */
import type { TransitionKind, TransitionVariant } from '../../shared/ipc'
import { clamp, noise, smooth } from './windows-curves'

type Ctx = CanvasRenderingContext2D
type Stop = [at: number, alpha: number]

export const STOPS = 14

/**
 * How much of the page entered shows at each distance (0..1) from where an edge `width` wide
 * sets off, when it has been on its way for `u`.
 */
export function softEdge(u: number, width: number): Stop[] {
  const front = (1 + width) * u
  const at = (d: number): Stop => [d, smooth(clamp((front - d) / width))]
  const from = clamp(front - width)
  const to = clamp(front)
  const stops = [at(0)]
  for (let i = 0; i <= STOPS; i++) stops.push(at(from + ((to - from) * i) / STOPS))
  stops.push(at(1))
  return stops
}

function paint(g: CanvasGradient, stops: Stop[], place: (d: number) => number[]): CanvasGradient {
  for (const [d, alpha] of stops)
    for (const at of place(d)) g.addColorStop(clamp(at), `rgba(0,0,0,${alpha.toFixed(4)})`)
  return g
}

const same = (d: number) => [d]

/** Fills the four quarters, each seen from the middle: x and y run from 0 there to 1 at the edge. */
function quarters(m: Ctx, w: number, h: number, fill: (q: Ctx) => void): void {
  for (const sx of [1, -1])
    for (const sy of [1, -1]) {
      m.save()
      m.translate(w / 2, h / 2)
      m.scale((sx * w) / 2, (sy * h) / 2)
      fill(m)
      m.restore()
    }
}

/**
 * The nearer (`far` false) or the farther of a point's two distances from the middle, sideways and
 * up or down: a cross, or a box. Each quarter is two triangles added up, which leaves no seam.
 */
function nearerOrFarther(m: Ctx, w: number, h: number, stops: Stop[], far: boolean, flip = false) {
  m.globalCompositeOperation = 'lighter'
  const place = flip ? (d: number) => [1 - d] : same
  quarters(m, w, h, (q) => {
    for (const sideways of [true, false]) {
      q.fillStyle = paint(
        sideways ? q.createLinearGradient(0, 0, 1, 0) : q.createLinearGradient(0, 0, 0, 1),
        stops,
        place,
      )
      q.beginPath()
      q.moveTo(0, 0)
      if (sideways === far) q.lineTo(1, 0)
      else q.lineTo(0, 1)
      q.lineTo(1, 1)
      q.closePath()
      q.fill()
    }
  })
}

const CORNER: Partial<Record<TransitionVariant, [number, number]>> = {
  fromTopLeft: [0, 0],
  fromTopRight: [1, 0],
  fromBottomLeft: [0, 1],
  fromBottomRight: [1, 1],
}

function wipeMask(m: Ctx, v: TransitionVariant, u: number, w: number, h: number): void {
  const [x, y] = CORNER[v] ?? [v === 'fromRight' ? 1 : 0, v === 'fromBottom' ? 1 : 0]
  const [tx, ty] = CORNER[v]
    ? [1 - x, 1 - y]
    : [
        v === 'fromRight' ? 0 : v === 'fromLeft' ? 1 : x,
        v === 'fromBottom' ? 0 : v === 'fromTop' ? 1 : y,
      ]
  m.scale(w, h)
  m.fillStyle = paint(m.createLinearGradient(x, y, tx, ty), softEdge(u, 1), same)
  m.fillRect(0, 0, 1, 1)
}

function splitMask(m: Ctx, v: TransitionVariant, u: number, w: number, h: number): void {
  const across = v === 'verticalOut' || v === 'verticalIn'
  const opens = v === 'verticalOut' || v === 'horizontalOut'
  const g = across ? m.createLinearGradient(0, 0, w, 0) : m.createLinearGradient(0, 0, 0, h)
  m.fillStyle = paint(g, softEdge(u, 1), (d) => {
    const half = (opens ? d : 1 - d) / 2
    return [0.5 - half, 0.5 + half]
  })
  m.fillRect(0, 0, w, h)
}

function shapeMask(m: Ctx, v: TransitionVariant, u: number, w: number, h: number): void {
  if (v === 'circle') {
    const g = m.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2)
    m.fillStyle = paint(g, softEdge(u, 0.33), same)
    m.fillRect(0, 0, w, h)
  } else if (v === 'diamond') {
    const stops = softEdge(u, 0.33)
    m.globalCompositeOperation = 'lighter'
    quarters(m, w, h, (q) => {
      q.fillStyle = paint(q.createLinearGradient(0, 0, 1, 1), stops, same)
      q.fillRect(0, 0, 1, 1)
    })
  } else if (v === 'plus') {
    nearerOrFarther(m, w, h, softEdge(u, 0.33), false)
    // a box closes in over the first half of the time, or opens over the second
  } else if (v === 'in') {
    nearerOrFarther(m, w, h, softEdge(clamp(u * 1.92), 0.075), true, true)
  } else nearerOrFarther(m, w, h, softEdge(clamp((u - 0.48) * 1.92), 0.075), true)
}

/** How many hands sweep the clock: a file can hold more than the one Effect Options offers. */
export const HANDS: Partial<Record<TransitionVariant, number>> = {
  clockwise2: 2,
  clockwise3: 3,
  clockwise4: 4,
  clockwise8: 8,
}

function clockMask(m: Ctx, v: TransitionVariant, u: number, w: number, h: number): void {
  const hands = HANDS[v] ?? 1
  const stops = softEdge(u, v === 'wedge' ? 0.33 : 0.11)
  // the hand goes round the slide as a square would see it: drawn on one, then stretched
  m.translate(w / 2, h / 2)
  m.scale(w / 2, h / 2)
  const g = m.createConicGradient(-Math.PI / 2, 0, 0)
  if (v === 'wedge') paint(g, stops, (d) => [d / 2, 1 - d / 2])
  else if (v === 'counterclockwise') paint(g, stops.slice().reverse(), (d) => [1 - d])
  else for (let i = 0; i < hands; i++) paint(g, stops, (d) => [(i + d) / hands])
  m.fillStyle = g
  m.fillRect(-1, -1, 2, 2)
}

const BARS = 100

/** Random Bars: streaks that come through one after another, each softly and into the next. */
function barsMask(m: Ctx, v: TransitionVariant, u: number, w: number, h: number): void {
  const g =
    v === 'horizontal' ? m.createLinearGradient(0, 0, 0, h) : m.createLinearGradient(0, 0, w, 0)
  for (let i = 0; i <= BARS; i++) {
    const half = 0.155 + 0.4 * noise(i)
    const from = Math.max(0, half - 0.35)
    const alpha = smooth(clamp((u - from) / (2 * (half - from))))
    g.addColorStop(i / BARS, `rgba(0,0,0,${alpha.toFixed(4)})`)
  }
  m.fillStyle = g
  m.fillRect(0, 0, w, h)
}

const DISSOLVE = { across: 160 / 3, down: 42, fade: 0.2 }

let sheet: Ctx | null = null

/** A canvas with a pixel for each tile of a Dissolve; null where there is none to be had. */
function tileSheet(m: Ctx, cols: number, rows: number): Ctx | null {
  if (!sheet) {
    const canvas = (m.canvas as HTMLCanvasElement).ownerDocument?.createElement('canvas')
    if (!canvas) return null
    canvas.width = cols
    canvas.height = rows
    sheet = canvas.getContext('2d', { willReadFrequently: true })
  }
  return sheet
}

/** Dissolve: small tiles, each fading in for a moment when its turn comes. */
function dissolveMask(m: Ctx, _v: TransitionVariant, u: number, w: number, h: number): void {
  const { across, down, fade } = DISSOLVE
  const cols = Math.ceil(across)
  const tiles = tileSheet(m, cols, down)
  if (!tiles) return
  const px = tiles.createImageData(cols, down)
  for (let i = 0; i < cols * down; i++)
    px.data[4 * i + 3] = 255 * clamp(((1 + fade) * u - noise(i)) / fade)
  tiles.putImageData(px, 0, 0)
  m.imageSmoothingEnabled = false
  // the last column runs a little past the edge
  m.drawImage(tiles.canvas, 0, 0, cols, down, 0, 0, (cols * w) / across, h)
}

export type Mask = (m: Ctx, v: TransitionVariant, u: number, w: number, h: number) => void

export const MASKS: Partial<Record<TransitionKind, Mask>> = {
  wipe: wipeMask,
  split: splitMask,
  shape: shapeMask,
  clock: clockMask,
  randomBars: barsMask,
  dissolve: dissolveMask,
}
