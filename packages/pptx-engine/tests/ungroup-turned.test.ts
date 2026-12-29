/**
 * ungroupElement of a turned or mirrored group: every member stays where it was seen.
 *
 * OOXML scales the members first (ext/chExt), then mirrors and turns the result about the
 * middle of the group. off/ext stay those of the unturned box: a member's own rot (its own plus
 * the group's) is what turns it on the slide.
 */
import { describe, it, expect } from 'vitest'
import { appendRawElements, createBlankPptx, openPptx, ungroupElement } from '../src/index'
import type { GroupElement } from '../src/types'

const sp = (name: string, x: number, y: number, cx: number, cy: number, rot?: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm${rot ? ` rot="${rot}"` : ''}><a:off x="${x}" y="${y}"/>` +
  `<a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  `<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`

// rot in 60000ths on the group xfrm + non-uniform scale (ext 4000x8000 vs chExt 2000x2000)
const grpXml = (rot: number, childrenXml: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm rot="${rot}"><a:off x="1000" y="2000"/><a:ext cx="4000" cy="8000"/>` +
  `<a:chOff x="0" y="0"/><a:chExt cx="2000" cy="2000"/></a:xfrm></p:grpSpPr>` +
  childrenXml +
  `</p:grpSp>`

async function ungroupRot(groupRot: number, childrenXml: string) {
  const opened = await openPptx(await createBlankPptx())
  const appended = appendRawElements(opened, 0, [grpXml(groupRot, childrenXml)])!
  const grpId = appended.elementIds[appended.elementIds.length - 1]!
  const fresh = ungroupElement(opened, 0, grpId)
  expect(fresh).not.toBeNull()
  return fresh!
}

describe('ungroupElement quarter-turn group rotation', () => {
  it('rot=90: child boxes rotate about the group centre, extents keep (non-uniform scale)', async () => {
    // scale x2/x4: children fill the top-left / bottom-left quadrant of the group
    const fresh = await ungroupRot(
      5400000,
      sp('A', 0, 0, 1000, 1000) + sp('B', 0, 1000, 1000, 1000),
    )
    const a = fresh.elements.find((e) => e.name === 'A')!
    const b = fresh.elements.find((e) => e.name === 'B')!
    // top-left quadrant rotated 90° CW lands in the top-right quadrant of the rotated bbox
    expect(a.transform.offset).toEqual({ x: 4000, y: 3000, cx: 2000, cy: 4000 })
    expect(a.transform.rot).toBe(5400000)
    expect(b.transform.offset).toEqual({ x: 0, y: 3000, cx: 2000, cy: 4000 })
    expect(b.transform.rot).toBe(5400000)
  })

  it('rot=180: child boxes mirror about the group centre, extents keep', async () => {
    const fresh = await ungroupRot(10800000, sp('A', 0, 0, 1000, 1000))
    const a = fresh.elements.find((e) => e.name === 'A')!
    // top-left quadrant mirrored to the bottom-right quadrant of the group box
    expect(a.transform.offset).toEqual({ x: 3000, y: 6000, cx: 2000, cy: 4000 })
    expect(a.transform.rot).toBe(10800000)
  })

  it('rot=270: child boxes rotate about the group centre, extents keep', async () => {
    const fresh = await ungroupRot(16200000, sp('A', 0, 0, 1000, 1000))
    const a = fresh.elements.find((e) => e.name === 'A')!
    // top-left quadrant rotated 90° CCW lands in the bottom-left quadrant of the rotated bbox
    expect(a.transform.offset).toEqual({ x: 0, y: 5000, cx: 2000, cy: 4000 })
    expect(a.transform.rot).toBe(16200000)
  })

  it('child rot adds the group rotation, normalized into 0..21600000', async () => {
    const fresh = await ungroupRot(
      5400000,
      sp('C90', 0, 0, 1000, 1000, 5400000) + sp('CNEG', 0, 1000, 1000, 1000, -5400000),
    )
    const c90 = fresh.elements.find((e) => e.name === 'C90')!
    const cneg = fresh.elements.find((e) => e.name === 'CNEG')!
    expect(c90.transform.rot).toBe(10800000) // 90° child + 90° group = 180°
    expect(cneg.transform.rot).toBe(0) // -90° + 90° = 0 → no rot attribute
    // a member on its side is as wide as the group scales it high; its middle does not move
    expect(c90.transform.offset).toEqual({ x: 3000, y: 4000, cx: 4000, cy: 2000 })
  })

  it('rot=0 groups keep the plain scale mapping', async () => {
    const fresh = await ungroupRot(0, sp('A', 0, 0, 1000, 1000))
    const a = fresh.elements.find((e) => e.name === 'A')!
    expect(a.transform.offset).toEqual({ x: 1000, y: 2000, cx: 2000, cy: 4000 })
    expect(a.transform.rot).toBe(0)
  })

  it('nested group child inherits the rotation too', async () => {
    const opened = await openPptx(await createBlankPptx())
    // outer group 1:1 (ext == chExt) so the inner group's kept-verbatim child
    // coordinate space keeps mapping its own children exactly
    const outer =
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm rot="5400000"><a:off x="1000" y="2000"/><a:ext cx="1000" cy="1000"/>` +
      `<a:chOff x="0" y="0"/><a:chExt cx="1000" cy="1000"/></a:xfrm></p:grpSpPr>` +
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="21" name="inner"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="1000"/>` +
      `<a:chOff x="0" y="0"/><a:chExt cx="1000" cy="1000"/></a:xfrm></p:grpSpPr>` +
      sp('X', 0, 0, 500, 500) +
      `</p:grpSp></p:grpSp>`
    const appended = appendRawElements(opened, 0, [outer])!
    const grpId = appended.elementIds[appended.elementIds.length - 1]!
    const fresh = ungroupElement(opened, 0, grpId)
    expect(fresh).not.toBeNull()
    // the inner group is lifted with the mapped box + accumulated rotation
    const innerEl = fresh!.elements.find((e) => e.type === 'group') as GroupElement
    expect(innerEl).toBeDefined()
    // inner fills the outer box → rotated 90° CW with it
    expect(innerEl.transform.offset).toEqual({ x: 1000, y: 2000, cx: 1000, cy: 1000 })
    expect(innerEl.transform.rot).toBe(5400000)
    // its own child space is kept verbatim: the inner group's rot carries the turn
    expect(innerEl.children[0]!.transform.offset).toEqual({ x: 0, y: 0, cx: 500, cy: 500 })
    expect(innerEl.children[0]!.transform.rot).toBe(0)
  })
})

describe('members stay where PowerPoint leaves them', () => {
  // What Ungroup gives in PowerPoint for Windows for a group of 4,000,000 x 2,000,000 around
  // (5,000,000, 3,000,000) whose members are laid out on 2,000,000 x 2,000,000
  const MEMBERS =
    sp('A', 0, 0, 1000000, 500000) +
    sp('B', 1200000, 900000, 800000, 1100000) +
    sp('C', 300000, 1000000, 600000, 400000, 5400000)
  type Box = [x: number, y: number, cx: number, cy: number, rot: number, flips: string]
  const seen = async (attrs: string, members = MEMBERS): Promise<Box[]> => {
    const opened = await openPptx(await createBlankPptx())
    const { elementIds } = appendRawElements(opened, 0, [
      '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        `<p:grpSpPr><a:xfrm${attrs}><a:off x="3000000" y="2000000"/><a:ext cx="4000000" cy="2000000"/>` +
        '<a:chOff x="0" y="0"/><a:chExt cx="2000000" cy="2000000"/></a:xfrm></p:grpSpPr>' +
        `${members}</p:grpSp>`,
    ])!
    return ungroupElement(opened, 0, elementIds.at(-1)!)!
      .elements.filter((e) => /^[A-Z]$/.test(e.name ?? ''))
      .map(({ transform: { offset: o, rot, flipH, flipV } }) => [
        o.x,
        o.y,
        o.cx,
        o.cy,
        rot,
        `${flipH ? 'H' : ''}${flipV ? 'V' : ''}`,
      ])
  }

  it.each<[string, Box[]]>([
    [
      '',
      [
        [3000000, 2000000, 2000000, 500000, 0, ''],
        [5400000, 2900000, 1600000, 1100000, 0, ''],
        [3900000, 2800000, 600000, 800000, 5400000, ''],
      ],
    ],
    [
      ' rot="1800000"',
      [
        [3508975, 1600481, 2000000, 500000, 1800000, ''],
        [5014230, 3439711, 1600000, 1100000, 1800000, ''],
        [3907180, 2373205, 600000, 800000, 7200000, ''],
      ],
    ],
    [
      ' rot="5400000"',
      [
        [4750000, 1750000, 2000000, 500000, 5400000, ''],
        [3750000, 3650000, 1600000, 1100000, 5400000, ''],
        [4500000, 1800000, 600000, 800000, 10800000, ''],
      ],
    ],
    [
      ' rot="16200000"',
      [
        [3250000, 3750000, 2000000, 500000, 16200000, ''],
        [4650000, 1250000, 1600000, 1100000, 16200000, ''],
        [4900000, 3400000, 600000, 800000, 0, ''],
      ],
    ],
    [
      ' rot="5400000" flipH="1"',
      [
        [4750000, 3750000, 2000000, 500000, 5400000, 'H'],
        [3750000, 1250000, 1600000, 1100000, 5400000, 'H'],
        [4500000, 3400000, 600000, 800000, 0, 'H'],
      ],
    ],
  ])('group%s', async (attrs, boxes) => {
    const got = await seen(attrs)
    got.forEach((box, i) =>
      box.forEach((v, k) =>
        typeof v === 'number'
          ? expect(Math.abs(v - (boxes[i]![k] as number)), `${i} ${k}`).toBeLessThanOrEqual(1)
          : expect(v).toBe(boxes[i]![k]),
      ),
    )
  })

  it('a member counts as lying on its side from 45 up to 135 degrees', async () => {
    const wide = async (deg: number) =>
      (await seen('', sp('A', 500000, 600000, 1000000, 500000, deg * 60000)))[0]!.slice(2, 4)
    for (const deg of [30, 44, 135, 180, 224, 315])
      expect(await wide(deg)).toEqual([2000000, 500000])
    for (const deg of [45, 60, 90, 134, 225, 300])
      expect(await wide(deg)).toEqual([1000000, 1000000])
  })
})
