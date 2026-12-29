import { describe, expect, it } from 'vitest'
import { linearRampStops } from '../src/renderer/konva-adapter'

/** Stops as 'position in %, color, alpha in %' one after another: '0 000 / 100 fff 50' */
const parse = (stops: string) =>
  stops.split(' / ').map((stop) => {
    const [pos, short, alpha = '100'] = stop.split(' ')
    const hex = short!.length === 3 ? short!.replace(/./g, '$&$&') : short!
    const byte = Math.round(Number(alpha) * 2.55)
    return { pos: Number(pos) / 100, color: `#${hex}${byte.toString(16).padStart(2, '0')}` }
  })

/** Red, green, blue and alpha of our ramp there, as a canvas draws it: straight from stop to stop */
function colorAt(stops: string, t: number): number[] {
  const flat = linearRampStops(parse(stops))
  const ramp = flat.flatMap((pos, i) => {
    if (i % 2) return []
    const [r, g, b, a = 1] = String(flat[i + 1])
      .match(/[\d.]+/g)!
      .map(Number)
    return [{ pos: Number(pos), color: [r!, g!, b!, a] }]
  })
  const next = Math.max(
    1,
    ramp.findIndex(({ pos }) => pos >= t),
  )
  const [from, to] = [ramp[next - 1]!, ramp[next]!]
  const share = Math.max(0, Math.min(1, (t - from.pos) / (to.pos - from.pos)))
  return from.color.map((v, k) => v + (to.color[k]! - v) * share)
}

/** Every eighth of the way in pictures PowerPoint for Windows made; one number for a gray */
const MEASURED: Array<[name: string, stops: string, colors: string]> = [
  ['two colors', '0 000 / 100 fff', '63 105 147 186 217 238 250'],
  ['two colors, listed from the end', '100 fff / 0 000', '63 105 147 186 217 238 250'],
  [
    'two colors that differ in every channel',
    '0 4F81BD / 100 1F497D',
    '78,127,187 74,123,181 69,116,173 61,106,161 51,94,148 43,84,136 35,77,129',
  ],
  ['there and back, by way of 30%', '0 000 / 30 fff / 100 000', '162 247 251 233 196 142 81'],
  ['back to another color', '0 000 / 50 fff / 100 101010', '64 128 191 255 195 136 76'],
  [
    'three colors',
    '0 f00 / 50 0f0 / 100 00f',
    '191,64,0 128,128,0 64,191,0 0,255,0 0,191,64 0,128,128 0,64,191',
  ],
  ['two colors that end early', '0 000 / 60 fff', '53 106 159 212 255 255 255'],
  ['two colors that start late', '40 000 / 100 fff', '0 0 0 42 96 149 202'],
  ['the first color twice', '0 000 / 50 000 / 100 fff', '0 0 0 0 64 128 191'],
  ['four stops', '0 000 / 40 fff / 60 fff / 100 000', '80 159 239 255 239 159 80'],
]

describe('gradient ramps mix as PowerPoint for Windows does', () => {
  it.each(MEASURED)('%s', (_name, stops, colors) => {
    colors.split(' ').forEach((color, i) => {
      const want = color.split(',').map(Number)
      const got = colorAt(stops, (i + 1) / 8)
      for (let k = 0; k < 3; k++)
        expect(Math.abs(got[k]! - want[k % want.length]!), `${i + 1}/8 of ${stops}`).toBeLessThan(2)
    })
  })

  // read in the slide show, where alpha does not change how the colors mix
  it('lets alpha go straight beside two colors', () => {
    for (const [t, gray, alpha] of [
      [0.25, 106, 0.87],
      [0.5, 184, 0.76],
      [0.75, 234, 0.63],
    ] as const) {
      const got = colorAt('0 000 / 100 fff 50', t)
      expect(Math.abs(got[0]! - gray)).toBeLessThan(5)
      expect(got[3]).toBeCloseTo(alpha, 1)
    }
  })

  it('takes the color of a stop nothing is seen of', () => {
    const got = colorAt('0 fff 0 / 50 000 / 100 000', 0.25)
    expect(Math.abs(got[0]! - 126)).toBeLessThan(5)
    expect(got[3]).toBeCloseTo(0.5, 2)
  })

  it('adds steps only where a canvas would mix otherwise', () => {
    const count = (stops: string) => linearRampStops(parse(stops)).length / 2
    expect(count('0 f00 / 100 f00')).toBe(2)
    expect(count('0 f00 / 50 0f0 / 100 00f')).toBe(3)
  })
})
