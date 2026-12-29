/**
 * The transitions measured on PowerPoint for Windows. What is pinned here is what was seen in its
 * exported video: which way things go, when they are where, and what never happens on the way.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { TRANSITION_KINDS, transitionVariantsOf } from '../src/renderer/transition-options'
import { MESH_KINDS } from '../src/renderer/video-export/mesh-transitions'
import {
  project,
  quadMesh,
  type Quad,
  type Vec3,
} from '../src/renderer/video-export/spatial-transitions'
import {
  along,
  bounce,
  cosine,
  quad,
  rush,
  settle,
} from '../src/renderer/video-export/windows-curves'
import { MASKS, softEdge } from '../src/renderer/video-export/windows-masks'
import { CAMERA, inFloor, windowsScene } from '../src/renderer/video-export/windows-scenes'
import { drawAsWindows } from '../src/renderer/video-export/windows-transitions'

const A = 16 / 9
const W = 200
const H = 100

type Kind = Parameters<typeof windowsScene>[0]
type Call = [name: string, ...args: unknown[]]

/** A context that writes down every call; gradients keep their own stops. */
function recorder(canvas?: unknown) {
  const calls: Call[] = []
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, name) => {
      if (name === 'canvas') return canvas
      return (...args: unknown[]) => {
        if (/^create\w+Gradient$/.test(String(name))) {
          const stops: Array<[number, number]> = []
          const g = {
            made: [String(name), ...args],
            stops,
            addColorStop: (at: number, colour: string) =>
              stops.push([at, Number(colour.split(',')[3]!.slice(0, -1))]),
          }
          return g
        }
        calls.push([String(name), ...args])
        if (name === 'createImageData')
          return { data: new Uint8ClampedArray((args[0] as number) * (args[1] as number) * 4) }
        return undefined
      }
    },
    set: (_t, name, value) => {
      calls.push([`${String(name)}=`, value])
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}

// the second canvas is made once and kept by the drawing code: every test reads the same one
const layerCanvas: Record<string, unknown> = { width: 0, height: 0 }
const layer = recorder(layerCanvas)
layerCanvas.getContext = () => layer.ctx
const page = { ownerDocument: { createElement: () => layerCanvas } }
layerCanvas.ownerDocument = page.ownerDocument

beforeEach(() => {
  layer.calls.length = 0
})

const frame = (
  kind: Parameters<typeof drawAsWindows>[3],
  variant: string | null,
  u: number,
  backdrop: { prev: string; next: string } | null = null,
) => {
  const { ctx, calls } = recorder(page)
  const drawn = drawAsWindows(
    ctx,
    'prev' as never,
    'next' as never,
    kind,
    variant as never,
    u,
    W,
    H,
    backdrop as never,
  )
  return { drawn, calls }
}
const images = (calls: Call[]) => calls.filter((c) => c[0] === 'drawImage').map((c) => c.slice(1))

const corners = (q: Quad): Vec3[] => {
  const at = (s: number, t: number): Vec3 => [
    q.o[0] + q.eu[0] * s + q.ev[0] * t,
    q.o[1] + q.eu[1] * s + q.ev[1] * t,
    q.o[2] + q.eu[2] * s + q.ev[2] * t,
  ]
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
}
const centre = (q: Quad): Vec3 => {
  const [a, , c] = corners(q)
  return [(a![0] + c![0]) / 2, (a![1] + c![1]) / 2, (a![2] + c![2]) / 2]
}
const scene = (kind: Kind, v: string, u: number) => windowsScene(kind, v as never, u, A)!
const card = (kind: Kind, v: string, u: number, page: Quad['page']) =>
  scene(kind, v, u).find((q) => q.page === page)!
const seen = (quads: Quad[]) => quads.filter((q) => q.alpha > 0 && quadMesh(q, CAMERA.eye))
/** Degrees a card is turned about the upright or the level line through it. */
const turnedY = (q: Quad) => (Math.atan2(-q.eu[2], q.eu[0]) * 180) / Math.PI
const turnedX = (q: Quad) => (Math.atan2(q.ev[2], q.ev[1]) * 180) / Math.PI

describe('the curves', () => {
  it('start and end where the pages rest', () => {
    for (const curve of [cosine, quad, rush, bounce, settle(12, 0.5), settle(22.5, 0.27)]) {
      expect(curve(0)).toBeCloseTo(0, 9)
      expect(curve(1)).toBeCloseTo(1, 9)
    }
    expect(quad(0.25)).toBe(0.125)
    expect(quad(0.75)).toBe(0.875)
    // a rush is over early and stays there
    expect(rush(0.6)).toBeLessThan(1)
    expect(rush(0.71)).toBe(1)
  })

  it('goes a little too far and comes back when it bounces', () => {
    const late = Array.from({ length: 40 }, (_, i) => bounce(0.78 + (0.22 * i) / 40))
    expect(Math.max(...late)).toBeGreaterThan(1.02)
    expect(Math.max(...late)).toBeLessThan(1.04)
    expect(Math.min(...late)).toBeGreaterThan(0.98)
  })

  it('follows a curve known only at some times through every one of them', () => {
    const values = [0, 3, 10, 12, 12]
    values.forEach((v, i) => expect(along(values, i / 4)).toBeCloseTo(v, 9))
    expect(along(values, 0.4)).toBeGreaterThan(3)
    expect(along(values, 0.4)).toBeLessThan(10)
    expect(along(values, 2)).toBe(12)
  })
})

describe('soft edges', () => {
  it('shows nothing at the start, everything at the end, and less the farther from the start', () => {
    for (const width of [0.075, 0.33, 1]) {
      expect(softEdge(0, width).every(([, a]) => a === 0)).toBe(true)
      expect(softEdge(1, width).every(([, a]) => a === 1)).toBe(true)
      const stops = softEdge(0.4, width)
      stops.forEach(([d, a], i) => {
        expect(d).toBeGreaterThanOrEqual(stops[i - 1]?.[0] ?? 0)
        expect(a).toBeLessThanOrEqual(stops[i - 1]?.[1] ?? 1)
      })
    }
  })

  /** What the mask of a frame was filled with. */
  const fills = (kind: Parameters<typeof frame>[0], v: string | null, u: number) => {
    layer.calls.length = 0
    frame(kind, v, u)
    return layer.calls
      .filter((c) => c[0] === 'fillStyle=')
      .map((c) => c[1] as { made: unknown[]; stops: Array<[number, number]> })
  }

  it('lays the page entered through its mask, over the page left', () => {
    const { calls } = frame('wipe', 'fromLeft', 0.5)
    expect(images(calls)).toEqual([
      ['prev', 0, 0],
      [layerCanvas, 0, 0],
    ])
    const names = layer.calls.map((c) => c.slice(0, 2).join(' '))
    expect(names).toContain('drawImage next')
    expect(names.indexOf('globalCompositeOperation= source-in')).toBeLessThan(
      names.indexOf('drawImage next'),
    )
    // the mask was painted in its own scale, which must be gone when the page is laid in
    const lay = layer.calls.findIndex((c) => c[0] === 'drawImage')
    const depth = layer.calls
      .slice(0, lay)
      .reduce((n, c) => n + (c[0] === 'save' ? 1 : c[0] === 'restore' ? -1 : 0), 0)
    expect(depth).toBe(1)
  })

  it('is the page itself before the start and at the end', () => {
    expect(images(frame('wipe', 'fromLeft', 0).calls)).toEqual([['prev', 0, 0]])
    expect(images(frame('clock', 'wedge', 1).calls)).toEqual([
      ['prev', 0, 0],
      ['next', 0, 0],
    ])
  })

  it('wipes from the side or the corner it is named for', () => {
    const line = (v: string | null) => fills('wipe', v, 0.5)[0]!.made
    expect(line('fromLeft')).toEqual(['createLinearGradient', 0, 0, 1, 0])
    expect(line('fromRight')).toEqual(['createLinearGradient', 1, 0, 0, 0])
    expect(line('fromTop')).toEqual(['createLinearGradient', 0, 0, 0, 1])
    expect(line('fromBottom')).toEqual(['createLinearGradient', 0, 1, 0, 0])
    expect(line('fromTopRight')).toEqual(['createLinearGradient', 1, 0, 0, 1])
    expect(line('fromBottomLeft')).toEqual(['createLinearGradient', 0, 1, 1, 0])
    // no choice in the file, and one a wipe does not have, are both From Right
    expect(line(null)).toEqual(line('fromRight'))
    expect(line('verticalOut')).toEqual(line('fromRight'))
  })

  it('opens a split from the middle and closes one from the edges', () => {
    const at = (v: string, where: number) =>
      fills('split', v, 0.4)[0]!
        .stops.filter(([d]) => Math.abs(d - where) < 1e-9)
        .map(([, a]) => a)
    expect(Math.max(...at('verticalOut', 0.5))).toBeGreaterThan(0.6)
    expect(Math.max(...at('verticalOut', 0))).toBe(0)
    expect(Math.max(...at('verticalIn', 0))).toBeGreaterThan(0.6)
    expect(Math.max(...at('verticalIn', 0.5))).toBe(0)
    expect(fills('split', null, 0.4)[0]!.made).toEqual(['createLinearGradient', 0, 0, W, 0])
    expect(fills('split', 'horizontalIn', 0.4)[0]!.made).toEqual([
      'createLinearGradient',
      0,
      0,
      0,
      H,
    ])
  })

  it('closes a box in over the first half of the time and opens one over the second', () => {
    const shown = (v: string, u: number) =>
      Math.max(...fills('shape', v, u).flatMap((g) => g.stops.map(([, a]) => a)))
    const hidden = (v: string, u: number) =>
      Math.min(...fills('shape', v, u).flatMap((g) => g.stops.map(([, a]) => a)))
    expect(shown('in', 0.1)).toBe(1)
    expect(hidden('in', 0.55)).toBe(1)
    expect(shown('out', 0.45)).toBe(0)
    expect(shown('out', 0.6)).toBe(1)
  })

  it('sweeps the clock with the hands the file asks for', () => {
    const sweep = (v: string) => fills('clock', v, 0.3)[0]!
    expect(sweep('clockwise').made).toEqual(['createConicGradient', -Math.PI / 2, 0, 0])
    const shownAt = (v: string, at: number) => {
      const stops = sweep(v)
        .stops.slice()
        .sort((a, b) => a[0] - b[0])
      return stops.filter(([d]) => d <= at + 1e-9).at(-1)![1]
    }
    expect(shownAt('clockwise', 0.1)).toBe(1)
    expect(shownAt('clockwise', 0.6)).toBe(0)
    expect(shownAt('counterclockwise', 0.6)).toBe(0)
    expect(shownAt('counterclockwise', 0.95)).toBe(1)
    // two hands: the same a half turn on
    expect(shownAt('clockwise2', 0.1)).toBe(1)
    expect(shownAt('clockwise2', 0.4)).toBe(0)
    expect(shownAt('clockwise2', 0.6)).toBe(1)
  })

  it('dissolves in tiles that all come, each once and for a moment', () => {
    const tiles = (u: number) => {
      layer.calls.length = 0
      frame('dissolve', null, u)
      const { data } = layer.calls.find((c) => c[0] === 'putImageData')![1] as {
        data: Uint8ClampedArray
      }
      return Array.from({ length: data.length / 4 }, (_, i) => data[4 * i + 3]!)
    }
    const all = tiles(0.99)
    expect(all).toHaveLength(54 * 42)
    let before = tiles(0.05)
    for (const u of [0.2, 0.4, 0.6, 0.8, 0.95]) {
      const now = tiles(u)
      now.forEach((a, i) => expect(a).toBeGreaterThanOrEqual(before[i]!))
      // most of them are either in or out
      expect(now.filter((a) => a > 0 && a < 255).length).toBeLessThan(now.length / 4)
      before = now
    }
    expect(all.every((a) => a > 200)).toBe(true)
    // laid over the whole frame with hard edges
    expect(layer.calls).toContainEqual(['imageSmoothingEnabled=', false])
    const laid = layer.calls.find((c) => c[0] === 'drawImage' && c.length > 4)!
    expect(laid.slice(2)).toEqual([0, 0, 54, 42, 0, 0, expect.closeTo((54 * W * 3) / 160, 6), H])
  })

  it('streaks random bars along the slide or across it', () => {
    expect(fills('randomBars', 'vertical', 0.3)[0]!.made).toEqual([
      'createLinearGradient',
      0,
      0,
      W,
      0,
    ])
    expect(fills('randomBars', 'horizontal', 0.3)[0]!.made[4]).toBe(H)
    const { stops } = fills('randomBars', 'vertical', 0.3)[0]!
    expect(stops.length).toBeGreaterThan(90)
    expect(new Set(stops.map(([, a]) => a)).size).toBeGreaterThan(50)
  })
})

describe('cards in space', () => {
  const kinds = TRANSITION_KINDS.filter((k) => windowsScene(k, 'fromRight', 0.5, A))
  const all = kinds.flatMap((kind) => transitionVariantsOf(kind).map((v) => [kind, v] as const))

  it('covers the kinds measured and leaves the rest', () => {
    expect([...kinds].sort()).toEqual(
      [
        'blinds',
        'box',
        'checkerboard',
        'conveyor',
        'cube',
        'doors',
        'flip',
        'flyThrough',
        'gallery',
        'orbit',
        'rotate',
        'switch',
        'window',
        'zoom',
      ].sort(),
    )
    for (const kind of [...MESH_KINDS, 'ferrisWheel', 'cut', 'morph'] as const) {
      const { drawn, calls } = frame(kind as never, null, 0.4)
      expect(drawn).toBe(false)
      expect(calls).toEqual([])
    }
  })

  it.each(all)('%s %s rests on the page left, then on the page entered', (kind, v) => {
    const covers = (quads: Quad[], page: Quad['page']) => {
      // the pieces of the page lie where they belong, unshaded, and nothing solid is over them
      const own = quads.filter((q) => q.page === page)
      const area = own.reduce((n, q) => n + (q.src[2] - q.src[0]) * (q.src[3] - q.src[1]), 0)
      expect(area).toBeCloseTo(1, 9)
      for (const q of own) {
        const [tl, , br] = corners(q)
        const rest = [
          (2 * q.src[0] - 1) * A,
          2 * q.src[1] - 1,
          0,
          (2 * q.src[2] - 1) * A,
          2 * q.src[3] - 1,
          0,
        ]
        ;[...tl!, ...br!].forEach((n, i) => expect(n).toBeCloseTo(rest[i]!, 6))
        expect(q.dim).toBeLessThan(1e-6)
        expect(q.alpha).toBe(1)
      }
    }
    const inFrame = (q: Quad) => {
      const mesh = quadMesh(q, CAMERA.eye)!
      const at = (s: number, t: number) =>
        project([0, 1, 2].map((i) => q.o[i]! + q.eu[i]! * s + q.ev[i]! * t) as Vec3, CAMERA.eye)
      const pts = [
        at(mesh.s[0], mesh.t[0]),
        at(mesh.s[1], mesh.t[0]),
        at(mesh.s[1], mesh.t[1]),
        at(mesh.s[0], mesh.t[1]),
      ]
      const xs = pts.map((p) => p[0])
      const ys = pts.map((p) => p[1])
      return (
        Math.min(...xs) < A - 1e-6 &&
        Math.max(...xs) > -A + 1e-6 &&
        Math.min(...ys) < 1 - 1e-6 &&
        Math.max(...ys) > -1 + 1e-6
      )
    }
    const first = seen(scene(kind, v, 0))
    covers(first, 'prev')
    const top = first.map((q) => q.page).lastIndexOf('prev')
    for (const q of first.slice(top + 1)) expect(inFrame(q)).toBe(false)
    const last = seen(scene(kind, v, 1))
    covers(last, 'next')
    for (const q of last.slice(last.map((q) => q.page).lastIndexOf('next') + 1))
      expect(inFrame(q)).toBe(false)
  })

  it('turns a five-sided cube, its near edge never leaving the screen', () => {
    for (const u of [0.1, 0.35, 0.5, 0.8]) {
      const [prev, next] = scene('cube', 'fromRight', u)
      const [, tr] = corners(prev!)
      const [tl] = corners(next!)
      expect(tr![2]).toBeCloseTo(0, 9)
      tl!.forEach((n, i) => expect(n).toBeCloseTo(tr![i]!, 9))
      expect(turnedY(next!) - turnedY(prev!)).toBeCloseTo(72, 9)
      const [up, down] = scene('cube', 'fromBottom', u)
      expect(corners(up!)[3]![2]).toBeCloseTo(0, 9)
      expect(corners(down!)[0]![1]).toBeCloseTo(corners(up!)[3]![1], 9)
    }
    expect(centre(card('cube', 'fromRight', 0.3, 'next'))[0]).toBeGreaterThan(0)
    expect(centre(card('cube', 'fromLeft', 0.3, 'next'))[0]).toBeLessThan(0)
    expect(centre(card('cube', 'fromTop', 0.3, 'next'))[1]).toBeLessThan(0)
    // a face turned well away is dark, one that faces the viewer is not
    expect(card('cube', 'fromRight', 0.2, 'next').dim).toBeGreaterThan(0.2)
    expect(card('cube', 'fromRight', 0.5, 'next').dim).toBe(0)
  })

  it('turns the walls of a box with a gap between them, from well inside the room', () => {
    const [prev, next] = scene('box', 'fromRight', 0.5)
    const [, tr] = corners(prev!)
    const [tl] = corners(next!)
    expect(tl![0] - tr![0]).toBeGreaterThan(0.1)
    expect(tr![2]).toBeLessThan(-2)
    // the content of a slide turns the same way in Rotate and Orbit, only unlit
    expect(scene('orbit', 'fromRight', 0.5)[0]!.o).toEqual(prev!.o)
    expect(scene('rotate', 'fromTop', 0.3)[1]!.eu).toEqual(scene('cube', 'fromTop', 0.3)[1]!.eu)
    expect(scene('orbit', 'fromLeft', 0.1).map((q) => q.dim)).toEqual([0, 0])
  })

  it('sends the page left to the side Switch is named for, the page entered from behind it', () => {
    expect(centre(card('switch', 'right', 0.5, 'prev'))[0]).toBeGreaterThan(1.6)
    expect(centre(card('switch', 'right', 0.5, 'next'))[0]).toBeLessThan(-1.6)
    expect(centre(card('switch', 'left', 0.5, 'prev'))[0]).toBeLessThan(-1.6)
    expect(scene('switch', 'right', 0.2).map((q) => q.page)).toEqual(['next', 'prev'])
    expect(scene('switch', 'right', 0.8).map((q) => q.page)).toEqual(['prev', 'next'])
  })

  it('flips a card over once, half-way a little before half the time', () => {
    const side = (u: number, v = 'right') => seen(scene('flip', v, u)).map((q) => q.page)
    expect(side(0.4)).toEqual(['prev'])
    expect(side(0.5)).toEqual(['next'])
    // to the right, its right edge goes away first
    const [tl, tr] = corners(card('flip', 'right', 0.3, 'prev'))
    expect(tr![2]).toBeLessThan(tl![2])
    const [ml, mr] = corners(card('flip', 'left', 0.3, 'prev'))
    expect(ml![2]).toBeLessThan(mr![2])
  })

  it('opens doors as the viewer walks in, and is through at seven tenths of the time', () => {
    const [next, left, right] = scene('doors', 'vertical', 0.5)
    // half-way there: the page entered is a slide's distance behind, half of it to go
    expect(centre(next!)[2]).toBeCloseTo(-1.5, 9)
    expect(next!.alpha).toBe(1)
    expect(left!.alpha).toBeCloseTo(0.5, 9)
    expect(corners(left!)[0]![0]).toBeCloseTo(-A, 9)
    expect(corners(right!)[1]![0]).toBeCloseTo(A, 9)
    expect(corners(left!)[1]![2]).toBeLessThan(corners(left!)[0]![2])
    const late = scene('doors', 'horizontal', 0.72)
    expect(late).toHaveLength(1)
    expect(centre(late[0]!)[2]).toBeCloseTo(0, 9)
    // a window lets the page entered show through from the start, and it starts farther off
    const pane = scene('window', 'vertical', 0.3)[0]!
    expect(pane.alpha).toBeCloseTo(0.3, 9)
    expect(centre(pane)[2]).toBeLessThan(centre(scene('doors', 'vertical', 0.3)[0]!)[2])
  })

  it('walks along a gallery: the wall turns, holds while the pages run, and turns back', () => {
    for (const kind of ['gallery', 'conveyor'] as const) {
      expect(turnedY(card(kind, 'fromRight', 0.4, 'prev'))).toBeCloseTo(-15, 6)
      expect(turnedY(card(kind, 'fromLeft', 0.6, 'next'))).toBeCloseTo(15, 6)
      const step = (u: number) => {
        const [a, b] = scene(kind, 'fromRight', u).map(centre)
        return Math.hypot(b![0] - a![0], b![2] - a![2])
      }
      // a tenth of a page between them, all the way
      for (const u of [0.1, 0.45, 0.9]) expect(step(u)).toBeCloseTo(2.2 * A, 6)
      expect(centre(card(kind, 'fromRight', 0.31, 'prev'))[0]).toBeGreaterThan(0)
      expect(centre(card(kind, 'fromRight', 0.69, 'next'))[0]).toBeGreaterThan(0)
      expect(centre(card(kind, 'fromRight', 0.6, 'prev'))[0]).toBeLessThan(-A)
    }
    // the conveyor stands back about half as far
    const back = (kind: Kind) => centre(card(kind, 'fromRight', 0.5, 'next'))[2]
    expect(back('conveyor')).toBeGreaterThan(back('gallery'))
  })

  it('hangs the mirror image of a gallery just under its page', () => {
    const q = card('gallery', 'fromRight', 0.4, 'prev')
    const floor = inFloor(q)
    const foot = corners(q)[3]!
    const [top] = corners(floor)
    expect(top![0]).toBeCloseTo(foot[0], 9)
    expect(top![1] - foot[1]).toBeCloseTo(0.019, 9)
    expect(floor.ev[1]).toBeCloseTo(0.5, 9)
  })

  it('zooms by one slide, the page left fading over the page entered', () => {
    const [next, prev] = scene('zoom', 'in', 0.5)
    expect([next!.page, prev!.page]).toEqual(['next', 'prev'])
    expect(centre(prev!)[2]).toBeCloseTo(1.5, 9)
    expect(centre(next!)[2]).toBeCloseTo(-1.5, 9)
    expect(next!.alpha).toBe(1)
    expect(prev!.alpha).toBeCloseTo(0.5, 9)
    // out of it the pages change places in depth but not in the order they are painted
    const [far, near] = scene('zoom', 'out', 0.5)
    expect(far!.page).toBe('next')
    expect(centre(far!)[2]).toBeCloseTo(1.5, 9)
    expect(centre(near!)[2]).toBeCloseTo(-1.5, 9)
  })

  it('spins the page entered in from a point for Zoom and Rotate, over the page left at rest', () => {
    const [prev, next] = scene('zoom', 'zoomAndRotate', 0.5)
    expect(centre(prev!)).toEqual([0, 0, 0])
    const [x, y] = project(corners(next!)[1]!, CAMERA.eye)
    const [cx, cy] = project(centre(next!), CAMERA.eye)
    expect(Math.hypot(x - cx, y - cy)).toBeCloseTo(0.5 * Math.hypot(A, 1), 6)
    // seven radians in all, and the right way up at the end
    const lean = (u: number) => {
      const q = scene('zoom', 'zoomAndRotate', u)[1]!
      return Math.atan2(q.eu[1], q.eu[0])
    }
    expect(lean(0.9)).toBeCloseTo(0.7, 9)
    expect(lean(1)).toBeCloseTo(0, 9)
  })

  it('flies past the page left, and lands with a bounce when asked to', () => {
    expect(card('flyThrough', 'in', 0.5, 'prev').alpha).toBeCloseTo(0.4, 9)
    expect(card('flyThrough', 'in', 0.5, 'next').alpha).toBeCloseTo(0.5, 9)
    expect(centre(card('flyThrough', 'in', 0.8, 'prev'))[2]).toBeGreaterThan(CAMERA.eye)
    expect(centre(card('flyThrough', 'in', 0.8, 'next'))[2]).toBeLessThan(0)
    expect(centre(card('flyThrough', 'inWithBounce', 0.83, 'next'))[2]).toBeGreaterThan(0)
    expect(centre(card('flyThrough', 'outWithBounce', 0.83, 'next'))[2]).toBeLessThan(0)
  })

  it('turns checkerboard tiles over one at a time, each showing one side', () => {
    for (const v of ['fromLeft', 'fromTop'])
      for (const u of [0.2, 0.4, 0.6]) {
        const quads = scene('checkerboard', v, u)
        expect(quads).toHaveLength(70)
        const shown = seen(quads).map((q) => q.src.join())
        expect(new Set(shown).size).toBe(shown.length)
      }
    // from the left: the first column is over before the last has begun
    const over = (u: number, col: number) =>
      seen(scene('checkerboard', 'fromLeft', u)).filter(
        (q) => q.page === 'next' && Math.abs(q.src[0] - col / 7) < 1e-9,
      ).length
    expect(over(0.45, 6)).toBe(0)
    expect(over(0.45, 0)).toBeGreaterThan(1)
    expect(over(0.53, 0)).toBe(5)
  })

  it('turns blinds from the middle out, three-sided and never in front of the screen', () => {
    for (const [v, n] of [
      ['vertical', 18],
      ['horizontal', 14],
    ] as const) {
      const quads = scene('blinds', v, 0.4)
      expect(quads).toHaveLength(2 * n)
      const turned = quads
        .filter((q) => q.page === 'prev')
        .map((q) => Math.abs(v === 'vertical' ? turnedY(q) : turnedX(q)))
      expect(turned[0]).toBeLessThan(turned[n / 2]!)
      expect(turned[0]).toBeCloseTo(turned[n - 1]!, 9)
      const z = quads.flatMap(corners).map((c) => c[2])
      expect(Math.max(...z)).toBeLessThan(1e-9)
      const [a, b] = quads
      const by = v === 'vertical' ? turnedY(b!) - turnedY(a!) : Math.abs(turnedX(b!) - turnedX(a!))
      expect(by).toBeCloseTo(120, 6)
    }
  })
})

describe('flat movement', () => {
  it('draws a frame over black, or over the backgrounds held where they are', () => {
    const cube = frame('cube', 'fromRight', 0.3).calls
    expect(cube.slice(0, 4)).toEqual([
      ['save'],
      ['globalAlpha=', 1],
      ['fillStyle=', '#000'],
      ['fillRect', 0, 0, W, H],
    ])
    const held = frame('orbit', 'fromRight', 0.3, { prev: 'bgPrev', next: 'bgNext' }).calls
    expect(images(held).slice(0, 2)).toEqual([
      ['bgPrev', 0, 0],
      ['bgNext', 0, 0],
    ])
    expect(held.some((c) => c[0] === 'fillRect')).toBe(false)
  })

  it('covers and uncovers sooner along a diagonal', () => {
    const at = (kind: 'cover' | 'pull', v: string, u: number) => {
      const [, moving] = images(frame(kind, v, u).calls)
      return Math.abs(moving![1] as number) / W
    }
    // Cover brings the page in, Uncover takes it away
    expect(at('cover', 'fromRight', 0.5)).toBeCloseTo(0.5, 2)
    expect(at('cover', 'fromTopRight', 0.3)).toBeLessThan(at('cover', 'fromRight', 0.3) - 0.3)
    expect(at('pull', 'fromTopRight', 0.4)).toBeGreaterThan(0.9)
    expect(at('pull', 'fromRight', 0.4)).toBeLessThan(0.3)
  })

  it('combs the page left away over the page entered, which lies still', () => {
    for (const [v, n] of [
      ['horizontal', 7],
      ['vertical', 10],
    ] as const) {
      const [still, ...teeth] = images(frame('comb', v, 0.3).calls)
      expect(still).toEqual(['next', 0, 0])
      expect(teeth).toHaveLength(n)
      expect(teeth.every((t) => t[0] === 'prev')).toBe(true)
      // every tooth keeps its place across the way it goes, and neighbours go opposite ways
      const off = teeth.map((t) => (v === 'horizontal' ? t[5] : t[6]) as number)
      const wide = teeth.reduce((sum, t) => sum + ((v === 'horizontal' ? t[4] : t[3]) as number), 0)
      expect(wide).toBe(v === 'horizontal' ? H : W)
      off.slice(1).forEach((o, i) => expect(o * off[i]!).toBeLessThanOrEqual(0))
    }
    // horizontal: the lowest tooth sets off first, to the right
    const [, lowest, second] = images(frame('comb', 'horizontal', 0.3).calls)
    expect(lowest![5]).toBeGreaterThan(-(second![5] as number))
    expect(lowest![6]).toBeGreaterThan(second![6] as number)
    expect(images(frame('comb', 'horizontal', 1).calls)).toEqual([['next', 0, 0]])
  })

  it('reveals one page after the other, never both at once in strength', () => {
    const drawn = (u: number, v = 'smoothlyFromRight') => {
      layer.calls.length = 0
      frame('reveal', v, u, { prev: 'bgPrev', next: 'bgNext' })
      return images(layer.calls).map((i) => i[0])
    }
    expect(drawn(0.2)).toEqual(['prev'])
    expect(drawn(0.8)).toEqual(['next'])
    // smoothly the backgrounds stay and cross; through black they darken with the page
    expect(images(frame('reveal', null, 0.2, { prev: 'bgPrev', next: 'bgNext' }).calls)[0]).toEqual(
      ['bgPrev', 0, 0],
    )
    expect(drawn(0.2, 'throughBlackFromLeft')).toEqual(['bgPrev', 'prev'])
    // the whole page, when the stage could not give its parts
    layer.calls.length = 0
    const whole = frame('reveal', null, 0.2).calls
    expect(whole).toContainEqual(['fillRect', 0, 0, W, H])
    expect(images(layer.calls)).toEqual([['prev', 0, 0]])
  })

  it('lets the page left fall over backwards, off the page entered', () => {
    expect(images(frame('fallOver', 'left', 0).calls)).toEqual([['prev', 0, 0]])
    const { calls } = frame('fallOver', 'left', 0.7)
    expect(images(calls)).toEqual([['next', 0, 0]])
    expect(calls.filter((c) => c[0] === 'createPattern')).toEqual([
      ['createPattern', 'prev', 'no-repeat'],
    ])
    // no point of the sheet comes in front of the screen: it narrows upwards, inside the frame
    const xs = calls.filter((c) => c[0] === 'lineTo').map((c) => c[1] as number)
    expect(Math.min(...xs)).toBeGreaterThan(-3)
    expect(Math.max(...xs)).toBeLessThan(W + 3)
    const gone = frame('fallOver', 'right', 0.95).calls
    expect(images(gone)).toEqual([['next', 0, 0]])
    expect(gone.some((c) => c[0] === 'createPattern')).toBe(false)
  })

  it('has a mask or a movement for every kind it says it draws', () => {
    for (const kind of TRANSITION_KINDS) {
      if (kind === 'none' || kind === 'random') continue
      const { drawn } = frame(kind as never, null, 0.4)
      if (MASKS[kind] || windowsScene(kind, 'fromRight', 0.4, A)) expect(drawn).toBe(true)
    }
  })
})
