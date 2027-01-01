/** The preset geometries, read from their definitions: outline, text rectangle, connection sites, handles. */
import {
  buildGeometry,
  evalGuides,
  type CustomGeometry,
  type Guide,
  type RawCmd,
  type RawPath,
} from './custgeom'
import { PRESET_SHAPES } from './preset-shapes'

/** Distances from the sides of the box, in the unit of the size given. */
export interface TextRect {
  l: number
  t: number
  r: number
  b: number
}

/** A yellow handle: the adjustments it moves along each axis (or as angle and radius), and where it is. */
interface HandleDef {
  polar: boolean
  /** axis 0 is across or the radius, 1 is down or the angle */
  refs: Array<{ axis: 0 | 1; name: string; min: string; max: string }>
  at: [string, string]
}

export interface PresetShape {
  adjust: Guide[]
  guides: Guide[]
  paths: string
  rect: string[]
  sites: Array<[string, string]>
  handles: HandleDef[]
}

const list = (s: string): string[] => (s ? s.split('|') : [])
const guide = (s: string): Guide => {
  const eq = s.indexOf('=')
  return { name: s.slice(0, eq), fmla: s.slice(eq + 1) }
}
const pair = (s: string) => s.split(' ') as [string, string]

function handle(s: string): HandleDef {
  const [kind, a, aMin, aMax, b, bMin, bMax, x, y] = s.split(' ') as string[]
  const refs: HandleDef['refs'] = [
    { axis: 0, name: a!, min: aMin!, max: aMax! },
    { axis: 1, name: b!, min: bMin!, max: bMax! },
  ]
  return { polar: kind === 'P', refs: refs.filter((r) => r.name !== '-'), at: [x!, y!] }
}

export function shapeFrom(
  adjust: string,
  guides: string,
  paths: string,
  rect = '',
  sites = '',
  handles = '',
): PresetShape {
  return {
    adjust: list(adjust).map(guide),
    guides: list(guides).map(guide),
    paths,
    rect: rect ? rect.split(' ') : [],
    sites: list(sites).map(pair),
    handles: list(handles).map(handle),
  }
}

let byName: Map<string, PresetShape> | undefined

function presetShape(preset: string | undefined): PresetShape | undefined {
  if (!byName) {
    byName = new Map()
    for (const [names, adjust, guides, paths, rect, sites, handles] of PRESET_SHAPES) {
      const shape = shapeFrom(adjust, guides, paths, rect, sites, handles)
      for (const name of names.split(' ')) byName.set(name, shape)
    }
  }
  return preset ? byName.get(preset) : undefined
}

/** The guides with the shape's own avLst values, as they stand in the file, in place of the defaults. */
export function guidesOf(shape: PresetShape, adjust?: Record<string, number>): Guide[] {
  const own = (g: Guide) =>
    Number.isFinite(adjust?.[g.name]) ? { name: g.name, fmla: `val ${adjust![g.name]}` } : g
  return [...shape.adjust.map(own), ...shape.guides]
}

export function valueIn(env: Record<string, number>) {
  return (tok: string): number => {
    const n = Number(tok)
    return Number.isFinite(n) ? n : (env[tok] ?? 0)
  }
}

const FILLS: Record<string, string> = {
  n: 'none',
  d: 'darken',
  e: 'darkenLess',
  l: 'lighten',
  m: 'lightenLess',
}
const POINTS = { M: 1, L: 1, Q: 2, C: 3 } as const

export function readPath(s: string): RawPath {
  const [, fill, bare, w, h, cmds] = /^([ndelm]?)(-?)(?:(\d+),(\d+))?:(.*)$/.exec(s)!
  const out: RawPath = {
    ...(w ? { w: Number(w), h: Number(h) } : {}),
    ...(fill ? { fill: FILLS[fill] } : {}),
    ...(bare ? { stroke: 'false' } : {}),
    cmds: [],
  }
  const toks = cmds!.split(' ')
  for (let i = 0; i < toks.length;) {
    const c = toks[i++] as RawCmd['c']
    if (c === 'Z') out.cmds.push({ c })
    else if (c === 'A') {
      const [wR, hR, stAng, swAng] = toks.slice(i, (i += 4)) as [string, string, string, string]
      out.cmds.push({ c, arc: { wR, hR, stAng, swAng } })
    } else {
      const pts = Array.from(
        { length: POINTS[c] },
        () => [toks[i++]!, toks[i++]!] as [string, string],
      )
      out.cmds.push({ c, pts })
    }
  }
  return out
}

const BUBBLES: ReadonlySet<string | undefined> = new Set([
  'wedgeRectCallout',
  'wedgeRoundRectCallout',
])

/** What a preset looks like in a box of the given size; undefined for a name there is no such shape for. */
export function presetGeometry(
  preset: string | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): CustomGeometry | undefined {
  const shape = w > 0 && h > 0 ? presetShape(preset) : undefined
  if (!shape) return undefined
  // a speech bubble that points into itself is drawn as the bubble alone: its tip on its edge
  const { adj1 = -20833, adj2 = 62500 } = adjust ?? {}
  const inside = Math.abs(adj1) < 50000 && Math.abs(adj2) < 50000
  const drawn = inside && BUBBLES.has(preset) ? { ...adjust, adj1: -20833, adj2: 50000 } : adjust
  return buildGeometry(list(shape.paths).map(readPath), guidesOf(shape, drawn), w, h)
}

/**
 * How far a preset geometry keeps its text from the sides of the box; undefined when the text
 * has the whole box.
 */
export function presetTextRect(
  preset: string | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): TextRect | undefined {
  const shape = w > 0 && h > 0 ? presetShape(preset) : undefined
  if (!shape?.rect.length || shape.rect.join(' ') === 'l t r b') return undefined
  const at = valueIn(evalGuides(guidesOf(shape, adjust), w, h))
  const [l, t, r, b] = shape.rect.map(at) as [number, number, number, number]
  // an adjustment can turn the rectangle inside out; the box is all there is then
  if (![l, t, r, b].every(Number.isFinite) || r <= l || b <= t) return undefined
  return { l, t, r: w - r, b: h - b }
}

/** Where connectors attach to a preset, in the unit of the size given; undefined when it has no place for them. */
export function presetSites(
  preset: string,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): Array<[number, number]> | undefined {
  const shape = presetShape(preset)
  if (!shape?.sites.length) return undefined
  const at = valueIn(evalGuides(guidesOf(shape, adjust), w, h))
  return shape.sites.map(([x, y]) => [at(x), at(y)])
}

export interface AdjustHandle {
  x: number
  y: number
  /** The adjustments after the handle was dragged to a point, all that the shape has */
  dragTo(x: number, y: number): Record<string, number>
}

/** The value in [lo, hi] that takes a handle nearest to where it is dragged. */
function nearest(lo: number, hi: number, off: (v: number) => number): number {
  // most handles move in step with their value
  const [a, b] = [off(lo), off(hi)]
  const straight = a === b ? lo : lo + (a / (a - b)) * (hi - lo)
  if (straight >= lo && straight <= hi && Math.abs(off(straight)) < 0.01) return straight
  let best = lo
  let step = (hi - lo) / 64
  for (let i = 1; i <= 64; i++)
    if (Math.abs(off(lo + i * step)) < Math.abs(off(best))) best = lo + i * step
  for (; step > 0.5; step /= 2)
    for (const v of [best - step, best + step])
      if (v >= lo && v <= hi && Math.abs(off(v)) < Math.abs(off(best))) best = v
  return best
}

/** The yellow handles of a preset in a box of the given size. */
export function adjustHandles(
  preset: string | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): AdjustHandle[] {
  return handlesOf(w > 0 && h > 0 ? presetShape(preset) : undefined, w, h, adjust)
}

export function handlesOf(
  shape: PresetShape | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): AdjustHandle[] {
  if (!shape) return []
  const now = Object.fromEntries(
    shape.adjust.map((g) => [g.name, adjust?.[g.name] ?? valueIn(evalGuides([g], w, h))(g.name)]),
  )
  return shape.handles.map(({ polar, refs, at }) => {
    const where = (values: Record<string, number>): [number, number] => {
      const val = valueIn(evalGuides(guidesOf(shape, values), w, h))
      return [val(at[0]), val(at[1])]
    }
    const [x, y] = where(now)
    const dragTo = (px: number, py: number) => {
      const values = { ...now }
      const fromCentre = (x: number, y: number) => [x - w / 2, y - h / 2] as const
      const off = ([hx, hy]: [number, number], axis: 0 | 1): number => {
        if (!polar) return axis ? hy - py : hx - px
        const [a, b, c, d] = [...fromCentre(hx, hy), ...fromCentre(px, py)]
        return axis
          ? Math.abs(Math.atan2(a * d - b * c, a * c + b * d)) * Math.min(w, h)
          : Math.hypot(a, b) - Math.hypot(c, d)
      }
      // twice: the angle can carry the radius along, and the other way round
      for (const { axis, name, min, max } of [...refs, ...refs]) {
        const val = valueIn(evalGuides(guidesOf(shape, values), w, h))
        const miss = (v: number) => off(where({ ...values, [name]: v }), axis)
        values[name] = Math.round(nearest(val(min), val(max), miss))
      }
      return values
    }
    return { x, y, dragTo }
  })
}
