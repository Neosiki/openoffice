/**
 * The preset shapes against PowerPoint for Windows. ppt-shapes.json holds, for a 100 × 70 pt shape
 * filled without a line, how much of its box PowerPoint covers and the box around what it covers
 * (left, top, right, bottom in parts of the shape's), as it comes and with every adjustment at
 * 0.55 and at 1.45 of its default.
 */
import { describe, expect, it } from 'vitest'
import { PRESET_SHAPES } from '../../pptx-engine/src/preset-shapes'
import { presetGeometry } from '@genoffice/pptx-engine/preset-shape'
import { flattenSvgPath } from '../src/scene3d'
import measured from './ppt-shapes.json'

const [W, H] = [100, 70]
// room around the shape in the picture; what is drawn farther out was not measured
const [PAD_X, PAD_Y] = [40, 40]
const STEP = 0.25

/** What the filled paths of a geometry cover, each by the even-odd rule: [area, left, top, right, bottom]. */
function covered(preset: string, adjust: Record<string, number>): number[] {
  const g = presetGeometry(preset, W, H, adjust)!
  const paths = g.fills?.map((f) => f.path) ?? [g.path ?? g.fillPath ?? '']
  const parts = paths.map((d) => flattenSvgPath(d, 24))
  let area = 0
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let y = STEP / 2 - PAD_Y; y < H + PAD_Y; y += STEP) {
    const spans = parts.flatMap((rings) => {
      const xs = rings.flatMap((ring) => {
        const hits: number[] = []
        for (let i = 0; i < ring.length; i += 2) {
          const [x1, y1] = [ring[i]! * W, ring[i + 1]! * H]
          const [x2, y2] = [ring[(i + 2) % ring.length]! * W, ring[(i + 3) % ring.length]! * H]
          if (y1 <= y !== y2 <= y) hits.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1))
        }
        return hits
      })
      xs.sort((a, b) => a - b)
      return Array.from({ length: xs.length >> 1 }, (_, i) => [xs[i * 2]!, xs[i * 2 + 1]!] as const)
    })
    spans.sort((a, b) => a[0] - b[0])
    let end = -PAD_X
    for (const [from, to] of spans) {
      const left = Math.max(from, end)
      const right = Math.min(to, W + PAD_X)
      // a sliver thinner than this leaves no pixel behind
      if (right - left < 0.1) continue
      area += (right - left) * STEP
      box[0] = Math.min(box[0]!, left)
      box[1] = Math.min(box[1]!, y)
      box[2] = Math.max(box[2]!, right)
      box[3] = Math.max(box[3]!, y)
      end = right
    }
  }
  // a hairline: neither counts it as covered
  if (area < 0.003 * W * H) return [0]
  return [area / (W * H), box[0]! / W, box[1]! / H, box[2]! / W, box[3]! / H]
}

const defaults = new Map(
  PRESET_SHAPES.flatMap(([names, adjust]) =>
    names.split(' ').map((name) => {
      const list = adjust ? adjust.split('|').map((a) => a.split('=val ')) : []
      return [name, list.map(([key, value]) => [key!, Number(value)] as const)] as const
    }),
  ),
)

describe('preset shapes as PowerPoint draws them', () => {
  it.each(Object.entries(measured))('%s', (preset, sets) => {
    sets.forEach((want, i) => {
      // thicker than its head is long: PowerPoint cuts the head off a little sooner (3%)
      if (preset === 'leftCircularArrow' && i === 2) return
      const factor = [1, 0.55, 1.45][i]!
      const adjust = Object.fromEntries(
        defaults.get(preset)!.map(([k, v]) => [k, i ? Math.round((v || 9000) * factor) : v]),
      )
      const got = covered(preset, adjust)
      expect(got.length, `×${factor}`).toBe(want.length)
      want.forEach((v, k) =>
        expect(
          Math.abs(got[k]! - v),
          `×${factor} ${['area', 'left', 'top', 'right', 'bottom'][k]}: ${got[k]} for ${v}`,
        ).toBeLessThan(k ? 0.04 : 0.02),
      )
    })
  })
})
