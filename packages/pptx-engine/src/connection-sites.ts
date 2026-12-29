/** Where connectors attach: the connection sites of a shape's geometry, in site-index order. */
import { elementSpid } from './animation'
import { evalGuides } from './custgeom'
import { presetSites } from './preset-shape'
import type { GroupElement, Slide, SlideElement } from './types'

export type ConnectionSide = 'top' | 'left' | 'bottom' | 'right'

/** A point of the element's box: 0..1 across and down, before flips and rotation */
export interface UnitPoint {
  u: number
  v: number
}

const SIDE_POINTS: Record<ConnectionSide, UnitPoint> = {
  top: { u: 0.5, v: 0 },
  left: { u: 0, v: 0.5 },
  bottom: { u: 0.5, v: 1 },
  right: { u: 1, v: 0.5 },
}
const EDGE_MIDPOINTS = [SIDE_POINTS.top, SIDE_POINTS.left, SIDE_POINTS.bottom, SIDE_POINTS.right]

interface SiteDef {
  guides: Array<{ name: string; fmla: string }>
  sites: Array<[string, string]>
}

const unitPoint = (x: number, y: number, w: number, h: number): UnitPoint => ({
  u: w > 0 ? x / w : 0.5,
  v: h > 0 ? y / h : 0.5,
})

function evalSites(def: SiteDef, w: number, h: number) {
  const env = evalGuides(def.guides, w, h)
  const at = (tok: string): number => {
    const n = Number(tok)
    return Number.isFinite(n) ? n : (env[tok] ?? 0)
  }
  return def.sites.map(([x, y]) => unitPoint(at(x), at(y), w, h))
}

/** The sites a custom geometry declares itself; null when it declares none. */
function customDef(xml: string): SiteDef | null {
  const start = xml.indexOf('<a:custGeom')
  const end = start < 0 ? -1 : xml.indexOf('</a:custGeom>', start)
  if (end < 0) return null
  const geom = xml.slice(start, end)
  const cxn = /<a:cxnLst>([\s\S]*?)<\/a:cxnLst>/.exec(geom)?.[1]
  if (!cxn) return null
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
  const guides: SiteDef['guides'] = []
  for (const list of geom.matchAll(/<a:(avLst|gdLst)>([\s\S]*?)<\/a:\1>/g)) {
    for (const gd of list[2]!.matchAll(/<a:gd\b[^>]*>/g)) {
      const name = attr(gd[0], 'name')
      const fmla = attr(gd[0], 'fmla')
      if (name && fmla) guides.push({ name, fmla })
    }
  }
  const sites = [...cxn.matchAll(/<a:pos\b[^>]*>/g)].map((pos): [string, string] => [
    attr(pos[0], 'x') ?? '0',
    attr(pos[0], 'y') ?? '0',
  ])
  return sites.length ? { guides, sites } : null
}

/**
 * The element's connection sites; what has none of its own (tables, groups, a
 * custom geometry without sites) takes the four edge midpoints.
 */
export function connectionSites(el: SlideElement): UnitPoint[] {
  const { cx: w, cy: h } = el.transform.offset
  if (el.type === 'shape' || el.type === 'text' || el.type === 'picture') {
    if (el.customGeometry) {
      const def = customDef(el.anchor?.originalXml ?? '')
      return def ? evalSites(def, w, h) : EDGE_MIDPOINTS
    }
    const sites = presetSites(el.presetGeometry ?? 'rect', w, h, el.adjust)
    if (sites) return sites.map(([x, y]) => unitPoint(x, y, w, h))
  }
  return EDGE_MIDPOINTS
}

/** Index of the site nearest to an edge midpoint (the midpoint itself on most presets). */
export function connectionSiteForSide(el: SlideElement, side: ConnectionSide): number {
  const want = SIDE_POINTS[side]
  let best = 0
  let bestD = Infinity
  connectionSites(el).forEach((s, i) => {
    const d = (s.u - want.u) ** 2 + (s.v - want.v) ** 2
    if (d < bestD) {
      best = i
      bestD = d
    }
  })
  return best
}

interface Pt {
  x: number
  y: number
}

/** A unit-box point of the element in its parent's space: mirrored by the flips, then rotated about the box centre. */
function boxPoint(el: SlideElement, p: UnitPoint): Pt {
  const t = el.transform
  const o = t.offset
  const dx = ((t.flipH ? 1 - p.u : p.u) - 0.5) * o.cx
  const dy = ((t.flipV ? 1 - p.v : p.v) - 0.5) * o.cy
  const cx = o.x + o.cx / 2
  const cy = o.y + o.cy / 2
  const rad = ((t.rot ?? 0) / 60000) * (Math.PI / 180)
  if (rad === 0) return { x: cx + dx, y: cy + dy }
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
}

/** A point of a group's child space in the space the group itself sits in. */
export function outOfGroup(grp: GroupElement, p: Pt): Pt {
  const o = grp.transform.offset
  const ch = grp.childOffset
  const cw = ch?.cx || o.cx
  const chh = ch?.cy || o.cy
  return boxPoint(grp, {
    u: cw > 0 ? (p.x - (ch?.x ?? o.x)) / cw : 0.5,
    v: chh > 0 ? (p.y - (ch?.y ?? o.y)) / chh : 0.5,
  })
}

export interface ConnectionTarget {
  el: SlideElement
  /** the groups it sits in, outermost first */
  groups: GroupElement[]
}

/** The object with this `<p:cNvPr id>`, on the slide or inside its groups. */
export function findConnectionTarget(
  slide: Slide,
  spid: number,
  skip?: SlideElement,
): ConnectionTarget | null {
  const walk = (els: SlideElement[], groups: GroupElement[]): ConnectionTarget | null => {
    for (const el of els) {
      if (el !== skip && (groups.length ? Number(el.nvId) : elementSpid(el)) === spid) {
        return { el, groups }
      }
      if (el.type !== 'group') continue
      const inside = walk(el.children, [...groups, el])
      if (inside) return inside
    }
    return null
  }
  return walk(slide.elements, [])
}

/** The target's connection sites in slide space, in site-index order. */
export function connectionSitePoints(target: ConnectionTarget): Pt[] {
  return connectionSites(target.el).map((site) =>
    target.groups.reduceRight((p, grp) => outOfGroup(grp, p), boxPoint(target.el, site)),
  )
}

/** One site of a top-level element in slide space; the box centre for an index it does not have. */
export function connectionPoint(el: SlideElement, idx: number): Pt {
  return boxPoint(el, connectionSites(el)[idx] ?? { u: 0.5, v: 0.5 })
}
