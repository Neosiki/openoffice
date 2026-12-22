/** Slide-level connectors attached to shapes inside groups follow the group and the child. */
import { describe, it, expect } from 'vitest'
import { parseSlide } from '../src/parse'
import { editGroupChildTransform, updateConnectorsForMoved } from '../src/index'
import type { GroupElement, Slide } from '../src/types'

const box = (x: number, y: number, cx: number, cy: number) =>
  `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/>`

const SP = (id: number, x: number, y: number, prst = 'rect') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="S${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm>${box(x, y, 1000, 600)}</a:xfrm>` +
  `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom></p:spPr></p:sp>`

const GRP = (id: number, ch: string, children: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm>${box(2000, 0, 1000, 600)}${ch}</a:xfrm></p:grpSpPr>${children}</p:grpSp>`

const CH_SAME = '<a:chOff x="2000" y="0"/><a:chExt cx="1000" cy="600"/>'

const CXN = (endId: number, endIdx = 1) =>
  '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="9" name="C"/>' +
  `<p:cNvCxnSpPr><a:stCxn id="2" idx="3"/><a:endCxn id="${endId}" idx="${endIdx}"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>` +
  `<p:spPr><a:xfrm>${box(1000, 300, 1000, 0)}</a:xfrm>` +
  '<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom></p:spPr></p:cxnSp>'

const load = (group: string, cxn = CXN(3)): Slide =>
  parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml:
      '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>' +
      `<p:nvGrpSpPr/><p:grpSpPr/>${SP(2, 0, 0)}${group}${cxn}</p:spTree></p:cSld></p:sld>`,
    ctx: {},
  })

const groupOf = (s: Slide) => s.elements.find((e) => e.type === 'group') as GroupElement
const cxnOf = (s: Slide) => s.elements.find((e) => e.connection)!
/** The connector starts at S2's right midpoint (1000, 300); returns where its other end lands. */
const endPoint = (s: Slide) => {
  const t = cxnOf(s).transform
  const o = t.offset
  return { x: t.flipH ? o.x : o.x + o.cx, y: t.flipV ? o.y : o.y + o.cy }
}

describe('connectors attached inside a group', () => {
  it('follow when the group moves', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    expect(updateConnectorsForMoved(s, [g.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 4000, y: 2300 })
    expect(cxnOf(s).dirtyTransform).toBe(true)
    // The attachment itself is untouched
    expect(cxnOf(s).connection).toEqual({ start: { id: 2, idx: 3 }, end: { id: 3, idx: 1 } })
  })

  it('map through a scaled child coordinate system', () => {
    // Child space 2000x1200 at (100, 200) shown at half size; S3 is its lower-right quarter
    const ch = '<a:chOff x="100" y="200"/><a:chExt cx="2000" cy="1200"/>'
    const s = load(GRP(5, ch, SP(3, 1100, 800)))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    updateConnectorsForMoved(s, [g.id])
    expect(endPoint(s)).toEqual({ x: 4500, y: 2450 })
  })

  it('follow the group resize, rotation and flip', () => {
    const run = (patch: object) => {
      const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
      const g = groupOf(s)
      Object.assign(g.transform, patch)
      updateConnectorsForMoved(s, [g.id])
      return endPoint(s)
    }
    expect(run({ offset: { x: 2000, y: 0, cx: 2000, cy: 1200 } })).toEqual({ x: 2000, y: 600 })
    // Centre (2500, 300): the left midpoint turns to the top
    expect(run({ rot: 90 * 60000 })).toEqual({ x: 2500, y: -200 })
    expect(run({ flipH: true })).toEqual({ x: 3000, y: 300 })
  })

  it('follow through nested groups', () => {
    const s = load(GRP(5, CH_SAME, GRP(6, CH_SAME, SP(3, 2000, 0))))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    updateConnectorsForMoved(s, [g.id])
    expect(endPoint(s)).toEqual({ x: 4000, y: 2300 })
  })

  it('follow when only the child moves', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    const child = g.children[0]!
    editGroupChildTransform(s, g.id, child.id, { x: 2500, y: 900, cx: 1000, cy: 600 }, 0)
    expect(updateConnectorsForMoved(s, [child.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 2500, y: 1200 })
  })

  it('a sibling of the attached child does not re-lay the connector', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0) + SP(4, 2000, 0)))
    expect(updateConnectorsForMoved(s, [groupOf(s).children[1]!.id])).toBe(0)
    expect(cxnOf(s).dirtyTransform).toBeFalsy()
  })

  it('an in-group end keeps its place when only the other end moves', () => {
    // Triangle site 5 is outside the approximated edge sites
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0, 'triangle')), CXN(3, 5))
    const s2 = s.elements.find((e) => e.name === 'S2')!
    s2.transform.offset = { x: 0, y: 1000, cx: 1000, cy: 600 }
    expect(updateConnectorsForMoved(s, [s2.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 2000, y: 300 })
  })
})
