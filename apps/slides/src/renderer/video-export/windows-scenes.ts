/**
 * The transitions PowerPoint for Windows plays with the pages, or pieces of them, as cards in
 * space. The numbers were read off the frames of its own video export by fitting this very camera
 * to them; the round ones are most likely PowerPoint's own. The drawing is spatial-transitions',
 * and so are the units: the slide is 2 tall, x to the right, y down, z toward the viewer.
 */
import type { TransitionKind, TransitionVariant } from '../../shared/ipc'
import { card, shift, turn, type Quad, type Vec3 } from './spatial-transitions'
import { along, bounce, clamp, cosine, noise, quad, rush } from './windows-curves'
import { STOPS } from './windows-masks'

type Img = CanvasImageSource
type Move = (p: Vec3) => Vec3
type Side = 'fromRight' | 'fromLeft' | 'fromTop' | 'fromBottom'

const DEG = 180 / Math.PI

/** The eye is 3 units from the screen; faces are lit by `light` below, not by the drawing code. */
export const CAMERA = { eye: 3, ease: 'linear', shade: 0 } as const

type Light = (cos: number) => number

/** A lamp at the eye that washes out what faces it, a softer one, and one that comes from the side. */
const LAMP: Light = (cos) => 0.33 + 0.95 * cos
const SOFT: Light = (cos) => 0.64 + 0.36 * cos
const ASIDE: Light = (cos) => 1 - 0.29 * Math.sqrt(Math.max(0, 1 - cos * cos))

function lit(q: Quad, light: Light): Quad {
  const n = [
    q.eu[1] * q.ev[2] - q.eu[2] * q.ev[1],
    q.eu[2] * q.ev[0] - q.eu[0] * q.ev[2],
    q.eu[0] * q.ev[1] - q.eu[1] * q.ev[0],
  ]
  const size = Math.hypot(n[0]!, n[1]!, n[2]!)
  return size > 0 ? { ...q, dim: clamp(1 - light(Math.abs(n[2]!) / size)) } : q
}

const RING = { step: 72, gap: 1.07 }

/**
 * The pages as neighbouring sides of a five-sided prism turning by one side: seen from outside
 * (Cube, Rotate), with its near edge held on the screen, or from the room inside it (Box, Orbit),
 * where the walls do not quite meet and the viewer stands back half-way.
 */
function ring(side: Side, u: number, aspect: number, inside: boolean): Quad[] {
  const across = side === 'fromRight' || side === 'fromLeft'
  const axis = across ? 'y' : 'x'
  const half = across ? aspect : 1
  const view = inside ? -1 : 1
  const toward = (side === 'fromRight' || side === 'fromTop' ? 1 : -1) * view
  const p = cosine(u)
  const turned = RING.step * p
  const wedge = RING.step / 2 / DEG
  const flat = (half / Math.tan(wedge)) * (inside ? RING.gap : 1)
  const back = inside
    ? Math.max(0, 1.4 * half - 0.64) * 4 * p * (1 - p)
    : (half / Math.sin(wedge)) * Math.cos(wedge - turned / DEG) - flat
  const hub: Vec3 = [0, 0, -view * flat]
  const away = shift(0, 0, -back)
  return [
    card('prev', aspect, [turn(axis, -toward * turned, hub), away]),
    card('next', aspect, [turn(axis, toward * (RING.step - turned), hub), away]),
  ]
}

/** Flip: degrees turned, and how far back the card is as a fraction of its half-width. */
const FLIP = {
  turned: [
    0, 0.15, 0.9, 2.75, 5.75, 9.7, 16.5, 30.5, 54, 85, 115.5, 141.5, 157.2, 165.7, 171.6, 175.4,
    177.7, 179, 179.7, 179.95, 180,
  ],
  back: [
    0, 0.01, 0.025, 0.056, 0.1, 0.155, 0.221, 0.298, 0.36, 0.39, 0.38, 0.292, 0.217, 0.162, 0.117,
    0.079, 0.048, 0.025, 0.012, 0.004, 0,
  ],
}

function flip(right: boolean, u: number, aspect: number): Quad[] {
  const turned = (right ? 1 : -1) * along(FLIP.turned, u)
  const away = shift(0, 0, -along(FLIP.back, u) * aspect)
  return [
    card('prev', aspect, [turn('y', turned), away]),
    card('next', aspect, [turn('y', turned + 180), away]),
  ]
}

/**
 * Switch: the page left moves aside and back while the page entered comes round from behind it.
 * How far aside is in half-widths, how far back in units, how much each leans in degrees.
 */
const SWITCH = {
  aside: [0, 0.097, 0.325, 0.603, 0.85, 0.984, 0.928, 0.692, 0.385, 0.118, 0],
  left: {
    back: [0, 0.01, 0.037, 0.079, 0.134, 0.198, 0.298, 0.443, 0.61, 0.72, 0.76],
    lean: [0, 1.6, 5.5, 10.2, 14.6, 17.05, 16, 11.7, 7.2, 3.5, 0],
  },
  entered: {
    back: [0.8, 0.76, 0.69, 0.572, 0.451, 0.348, 0.257, 0.168, 0.085, 0.026, 0],
    lean: [0, 2.5, 6, 8.9, 11.8, 13.5, 13, 9.6, 5.4, 1.55, 0],
  },
}

function switched(right: boolean, u: number, aspect: number): Quad[] {
  const way = right ? 1 : -1
  const aside = along(SWITCH.aside, u) * aspect
  const at = (page: Quad['page'], side: number, m: { back: number[]; lean: number[] }) =>
    card(page, aspect, [
      turn('y', -side * along(m.lean, u)),
      shift(side * aside, 0, -along(m.back, u)),
    ])
  const prev = at('prev', way, SWITCH.left)
  const next = at('next', -way, SWITCH.entered)
  return along(SWITCH.left.back, u) < along(SWITCH.entered.back, u) ? [next, prev] : [prev, next]
}

/**
 * Two leaves hinged on their outer edges swing away as the viewer goes in between them, `reach`
 * past where they hung, toward the page entered. Doors shut out the dark; a Window's page shows
 * through all the while.
 */
function leaves(level: boolean, u: number, aspect: number, reach: number, shown: number): Quad[] {
  const near = reach * rush(u)
  const out = [card('next', aspect, [shift(0, 0, -3 * (reach - near))], { alpha: shown })]
  if (near >= 0.98) return out
  const open = 1.5 * near * DEG
  const leaf = (axis: 'x' | 'y', deg: number, hinge: Vec3, src: Quad['src']) =>
    card('prev', aspect, [turn(axis, deg, hinge), shift(0, 0, 3 * near)], { src, alpha: 1 - near })
  if (level) {
    out.push(leaf('x', -open, [0, -1, 0], [0, 0, 1, 0.5]))
    out.push(leaf('x', open, [0, 1, 0], [0, 0.5, 1, 1]))
  } else {
    out.push(leaf('y', open, [-aspect, 0, 0], [0, 0, 0.5, 1]))
    out.push(leaf('y', -open, [aspect, 0, 0], [0.5, 0, 1, 1]))
  }
  return out
}

/** Gallery and Conveyor: how far the wall draws aside and back when it is turned, in half-widths. */
const WALL = { gallery: { aside: 0.107, back: 0.42 }, conveyor: { aside: 0.06, back: 0.233 } }
const WALL_TURN = 0.318
const WALL_SPAN = 1.1
/** The floor under a Gallery starts this far below the pages and shows this much of them (units) */
const FLOOR = { gap: 0.019, depth: 0.5, fade: 6.2 }

/** Pages side by side on a wall that turns a little, runs one page along, and turns back. */
function wall(kind: keyof typeof WALL, from: 1 | -1, u: number, aspect: number): Quad[] {
  const turned = Math.min(1, Math.min(u, 1 - u) / WALL_TURN)
  const run = quad(clamp((u - WALL_TURN) / (1 - 2 * WALL_TURN)))
  const span = 2 * aspect * WALL_SPAN
  const { aside, back } = WALL[kind]
  const hang: Move[] = [
    turn('y', -from * 15 * turned),
    shift(from * aside * aspect * turned * turned, 0, -back * aspect * turned),
  ]
  return [
    card('prev', aspect, [shift(-from * run * span, 0, 0), ...hang]),
    card('next', aspect, [shift(from * (1 - run) * span, 0, 0), ...hang]),
  ]
}

/** The page of a Gallery mirrored in its floor: hung below it, drawn from the picture `floorOf` makes. */
export function inFloor(q: Quad): Quad {
  const down = (k: number): Vec3 => [q.ev[0] * k, q.ev[1] * k, q.ev[2] * k]
  const drop = down(1 + FLOOR.gap / 2)
  return {
    ...q,
    o: [q.o[0] + drop[0], q.o[1] + drop[1], q.o[2] + drop[2]],
    ev: down(FLOOR.depth / 2),
    src: [0, 0, 1, FLOOR.depth / 2],
  }
}

const floors = new WeakMap<object, HTMLCanvasElement>()

/** The foot of a page upside down and fading into black; null where it cannot be made. */
export function floorOf(img: Img, w: number, h: number): Img | null {
  if (typeof HTMLCanvasElement === 'undefined' || !(img instanceof HTMLCanvasElement)) return null
  const kept = floors.get(img)
  if (kept && kept.width === w) return kept
  const deep = Math.max(1, Math.round((h * FLOOR.depth) / 2))
  const canvas = img.ownerDocument.createElement('canvas')
  canvas.width = w
  canvas.height = deep
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.save()
  ctx.scale(1, -1)
  ctx.drawImage(img, 0, -h)
  ctx.restore()
  const g = ctx.createLinearGradient(0, 0, 0, deep)
  for (let i = 0; i <= STOPS; i++) {
    const shown = i === STOPS ? 0 : Math.exp((-FLOOR.fade * FLOOR.depth * i) / STOPS)
    g.addColorStop(i / STOPS, `rgba(0,0,0,${(1 - shown).toFixed(4)})`)
  }
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, deep)
  floors.set(img, canvas)
  return canvas
}

/** Zoom: the viewer moves by one slide's distance, in through the page left or back out of it. */
function zoom(v: TransitionVariant, u: number, aspect: number): Quad[] {
  if (v === 'zoomAndRotate') {
    const size = Math.max(0.001, u)
    const spin = 7 * (1 - u) * DEG
    return [
      card('prev', aspect, []),
      card('next', aspect, [turn('z', spin), shift(0, 0, 3 - 3 / size)], {
        alpha: 1 - (1 - u) ** 3,
      }),
    ]
  }
  const p = quad(u)
  const way = v === 'out' ? -1 : 1
  // the page left fades over the page entered, wherever the two are
  return [
    card('next', aspect, [shift(0, 0, -way * 3 * (1 - p))]),
    card('prev', aspect, [shift(0, 0, way * 3 * p)], { alpha: 1 - p }),
  ]
}

/** Fly Through goes a little further than Zoom: past the page left, or back from beyond the new one. */
function fly(v: TransitionVariant, u: number, aspect: number): Quad[] {
  const inward = v === 'in' || v === 'inWithBounce'
  const gone = 1.2 * (v === 'inWithBounce' || v === 'outWithBounce' ? bounce(u) : quad(u))
  const way = inward ? 1 : -1
  const prev = card('prev', aspect, [shift(0, 0, way * 3 * gone)], { alpha: 1 - gone })
  const next = card('next', aspect, [shift(0, 0, -way * 3 * (1.2 - gone))], { alpha: u })
  return inward ? [next, prev] : [prev, next]
}

const BOARD = { across: 7, down: 5, turn: 0.345 }

/** Checkerboard: tiles that turn over one by one, from the left or from the top, over black. */
function board(fromTop: boolean, u: number, aspect: number): Quad[] {
  const { across, down } = BOARD
  const out: Quad[] = []
  for (let r = 0; r < down; r++)
    for (let c = 0; c < across; c++) {
      const place = fromTop ? r / (down - 1) : c / (across - 1)
      const start = 0.05 + 0.3 * place + 0.25 * noise(r * across + c + 101)
      const turned = 180 * clamp((u - start) / BOARD.turn)
      const hub: Vec3 = [((2 * c + 1) / across - 1) * aspect, (2 * r + 1) / down - 1, 0]
      const src: Quad['src'] = [c / across, r / down, (c + 1) / across, (r + 1) / down]
      const over = (deg: number) => turn(fromTop ? 'x' : 'y', fromTop ? -deg : deg, hub)
      // the side that faces away is not drawn
      out.push(card('prev', aspect, [over(turned)], { src }))
      out.push(card('next', aspect, [over(turned - 180)], { src }))
    }
  return out
}

/**
 * Blinds: three-sided slats, each turning by one side with its near edge held on the screen, the
 * middle ones first.
 */
function slats(level: boolean, u: number, aspect: number): Quad[] {
  const n = level ? 14 : 18
  const axis = level ? 'x' : 'y'
  const reach = level ? 1 : aspect
  const half = reach / n
  const flat = half / Math.sqrt(3)
  const out: Quad[] = []
  for (let i = 0; i < n; i++) {
    const middle = (n - 1) / 2
    const start = 0.02 + (0.306 * Math.abs(i - middle)) / middle
    const turned = 120 * quad(clamp((u - start) / 0.572))
    const at = ((2 * i + 1) / n - 1) * reach
    const hub: Vec3 = level ? [0, at, -flat] : [at, 0, -flat]
    const away = shift(0, 0, flat - 2 * flat * Math.cos((60 - turned) / DEG))
    const src: Quad['src'] = level ? [0, i / n, 1, (i + 1) / n] : [i / n, 0, (i + 1) / n, 1]
    const toward = level ? -1 : 1
    out.push(card('prev', aspect, [turn(axis, -toward * turned, hub), away], { src }))
    out.push(card('next', aspect, [turn(axis, toward * (120 - turned), hub), away], { src }))
  }
  return out
}

/** The cards of a frame, in the order they are painted, and how they are lit; null for a flat kind. */
export function windowsScene(
  kind: TransitionKind,
  v: TransitionVariant,
  u: number,
  aspect: number,
): Quad[] | null {
  const side = v as Side
  const from = v === 'fromLeft' ? -1 : 1
  const light = (quads: Quad[], by: Light) => quads.map((q) => lit(q, by))
  switch (kind) {
    case 'cube':
      return light(ring(side, u, aspect, false), LAMP)
    case 'rotate':
      return ring(side, u, aspect, false)
    case 'box':
      return light(ring(side, u, aspect, true), LAMP)
    case 'orbit':
      return ring(side, u, aspect, true)
    case 'flip':
      return light(flip(v !== 'left', u, aspect), SOFT)
    case 'switch':
      return light(switched(v !== 'left', u, aspect), ASIDE)
    case 'doors':
      return leaves(v === 'horizontal', u, aspect, 1, 1)
    case 'window':
      return leaves(v === 'horizontal', u, aspect, 1.2, u)
    case 'gallery':
    case 'conveyor':
      return wall(kind, from, u, aspect)
    case 'zoom':
      return zoom(v, u, aspect)
    case 'flyThrough':
      return fly(v, u, aspect)
    case 'checkerboard':
      return light(board(v === 'fromTop', u, aspect), LAMP)
    case 'blinds':
      return light(slats(v === 'horizontal', u, aspect), LAMP)
    default:
      return null
  }
}
