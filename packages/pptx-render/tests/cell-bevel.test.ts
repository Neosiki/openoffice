/** cell3D bevel shading, checked against a PowerPoint probe deck of black and dark gray cells. */
import { describe, it, expect } from 'vitest'
import { bevelFaceColor, buildCellBevel } from '../src/cell-bevel'

const outer = (b: ReturnType<typeof buildCellBevel>, e: 't' | 'r' | 'b' | 'l') =>
  b.edges[e][0]!.color

const red = (color: string) => parseInt(color.slice(1, 3), 16)

describe('cell3D bevel', () => {
  it('darkens the face to 86% of the fill', () => {
    expect(bevelFaceColor('#FFFFFF')).toBe('#DBDBDB')
    expect(bevelFaceColor('#990033')).toBe('#84002C')
  })

  it('light from the top: bright on the left, dark on the right, the rest little changed', () => {
    const b = buildCellBevel('#808080', 8, undefined, 't')
    expect(b.widthPx).toBe(8)
    expect(red(outer(b, 'l'))).toBe(255)
    expect(red(outer(b, 't'))).toBe(124)
    expect(red(outer(b, 'r'))).toBe(36)
    expect(red(outer(b, 'b'))).toBe(104)
    // every band ends in the face
    for (const e of ['t', 'r', 'b', 'l'] as const)
      expect(b.edges[e].at(-1)).toEqual({ pos: 1, color: bevelFaceColor('#808080') })
  })

  it('the highlight is white light, seen on a black cell too', () => {
    const b = buildCellBevel('#000000', 8, undefined, 't')
    expect(Math.max(...b.edges.l.map((s) => red(s.color)))).toBeGreaterThan(60)
    expect(Math.max(...b.edges.r.map((s) => red(s.color)))).toBe(0)
  })

  it('a quarter turn of the light moves every band on by one edge', () => {
    const top = buildCellBevel('#4472C4', 8, 'slope', 't').edges
    const right = buildCellBevel('#4472C4', 8, 'slope', 'r').edges
    expect(right).toEqual({ t: top.l, r: top.t, b: top.r, l: top.b })
  })

  it('light from a corner is halfway between its two sides', () => {
    const [t, tr, r] = (['t', 'tr', 'r'] as const).map((d) =>
      red(outer(buildCellBevel('#606060', 8, 'angle', d), 't')),
    )
    expect(tr).toBe(Math.round((t! + r!) / 2))
  })

  it("keeps a translucent fill's alpha on the face and every band", () => {
    expect(bevelFaceColor('#F9F5F480')).toBe('#D6D3D280')
    const b = buildCellBevel('#F9F5F480', 8, undefined, 't')
    for (const e of ['t', 'r', 'b', 'l'] as const)
      for (const s of b.edges[e]) expect(s.color).toMatch(/^#[0-9A-F]{6}80$/)
  })

  it('no lightRig is light from the top, an unknown bevel the round one', () => {
    const plain = buildCellBevel('#4472C4', 8, undefined, 't')
    expect(buildCellBevel('#4472C4', 8, undefined, undefined)).toEqual(plain)
    expect(buildCellBevel('#4472C4', 8, 'nonsense', 't')).toEqual(plain)
    expect(buildCellBevel('#4472C4', 8, 'angle', 't')).not.toEqual(plain)
  })
})
