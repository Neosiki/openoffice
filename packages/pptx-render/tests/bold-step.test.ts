import { describe, expect, it } from 'vitest'
import { boldStep, thickensPlain } from '../src/bold-step'
import { boldWidth, OpentypeMetrics, type OpentypeFontLike, type RunStyle } from '../src/metrics'
import { layoutText } from '../src/text-layout'
import { makeViewport } from '../src/coords'

/** The tables boldStep looks at, and nothing else. `at` = bytes before the face, as in a collection. */
function face(o: {
  em: number
  flags?: number
  weight?: number
  /** OS/2 fsSelection */
  selection?: number
  tables?: string[]
  at?: number
}): DataView {
  const tags = ['OS/2', 'head', ...(o.tables ?? [])]
  const at = o.at ?? 0
  const data = at + 12 + 16 * tags.length
  const v = new DataView(new ArrayBuffer(data + 96 + 54))
  v.setUint16(at + 4, tags.length)
  tags.forEach((tag, i) => {
    const record = at + 12 + 16 * i
    for (let k = 0; k < 4; k++) v.setUint8(record + k, tag.charCodeAt(k))
    v.setUint32(record + 8, tag === 'head' ? data + 96 : data)
  })
  v.setUint16(data + 4, o.weight ?? 400)
  v.setUint16(data + 62, o.selection ?? 0)
  v.setUint16(data + 96 + 16, o.flags ?? 0)
  v.setUint16(data + 96 + 18, o.em)
  return v
}

describe('boldStep', () => {
  // [em, the advances of the face, the ones PowerPoint sets its bold text with], measured
  const smaller: Array<[string, number, number[], number[]]> = [
    ['KoPub돋움체', 1000, [872, 506, 563, 300, 290, 232], [856, 497, 553, 295, 285, 229]],
    [
      '나눔손글씨 펜',
      1000,
      [665, 629, 613, 280, 359, 610, 242, 190, 199],
      [653, 618, 602, 276, 353, 599, 238, 187, 196],
    ],
    ['HY견고딕', 1024, [1024, 640, 896, 384, 341], [1005, 629, 880, 378, 335]],
    ['바탕', 1024, [555, 916, 296, 610, 299], [545, 899, 291, 599, 294]],
    ['MV Boli', 2048, [1000, 993, 1896, 518, 827, 745], [981, 975, 1860, 509, 812, 731]],
    ['Gabriola', 4096, [715, 1465, 2637, 787, 937, 672], [702, 1437, 2586, 772, 919, 660]],
  ]
  it.each(smaller)('sets the letters of %s in 98%% of the em', (_name, em, own, bold) => {
    for (const flags of [0b100, 0b10000, 0b11101]) {
      const step = boldStep(face({ em, flags }))!
      expect(own.map((w) => step(w))).toEqual(bold)
    }
  })

  it('adds a unit where the letters widen in proportion, or say from which size on they do', () => {
    expect(boldStep(face({ em: 2048, flags: 0b1011 }))!(1000)).toBe(1001)
    expect(boldStep(face({ em: 1000, flags: 0b10100, tables: ['LTSH'] }))!(500)).toBe(501)
  })

  it('adds 27 units to every letter of CFF outlines, whatever the em', () => {
    for (const em of [900, 1000, 2048])
      for (const table of ['CFF ', 'CFF2'])
        expect(boldStep(face({ em, flags: 0b10100, tables: [table] }))!(560, 2)).toBe(560 + 54)
  })

  it('leaves a face that is bold enough, or that cannot be read', () => {
    expect(boldStep(face({ em: 1000, weight: 600 }))).toBeUndefined()
    expect(boldStep(face({ em: 1000, weight: 590 }))).toBeDefined()
    expect(boldStep(new DataView(new ArrayBuffer(8)))).toBeUndefined()
  })

  it('reads a face inside a collection', () => {
    expect(boldStep(face({ em: 1024, flags: 0b100, at: 40 }), 40)!(1024)).toBe(1005)
  })
})

describe('thickensPlain', () => {
  const cff = (weight: number, selection = 0, table = 'CFF ') =>
    thickensPlain(face({ em: 1000, weight, selection, tables: [table] }))

  it('holds for thin CFF faces that do not say they are regular', () => {
    // S-Core Dream 4: weight 200
    expect(cff(200)).toBe(true)
    expect(cff(100)).toBe(true)
    expect(cff(200, 1 << 6)).toBe(false)
    expect(cff(300)).toBe(false)
    expect(cff(200, 0, 'glyf')).toBe(false)
    expect(thickensPlain(new DataView(new ArrayBuffer(8)))).toBe(false)
  })
})

describe('bold text in a family without a bold face', () => {
  /** Every letter is 500 units of 1000 wide; bold is made of it */
  const font = (bold: boolean): OpentypeFontLike => ({
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    getAdvanceWidth: (text, size) => text.length * 0.5 * size,
    ...(bold ? { boldStep: boldStep(face({ em: 1000, flags: 0b10100 }))! } : {}),
  })
  const metrics = new OpentypeMetrics((style) => font(style.bold))
  const style = (bold: boolean): RunStyle => ({
    fontFamily: 'HY헤드라인M',
    fontSizePx: 100,
    bold,
    italic: false,
  })

  it('measures by the step of its letters', () => {
    expect(metrics.measure('Mag', style(false))).toBeCloseTo(150, 6)
    // round(1500 × 0.981) + 3
    expect(metrics.measure('Mag', style(true))).toBeCloseTo(147.5, 6)
    expect(boldWidth(50, 'M', style(true), font(false))).toBe(50)
    expect(metrics.thickens(style(false))).toBe(false)
    expect(metrics.thickens(style(true))).toBe(true)
  })

  it('tells the renderer how wide to spread them', () => {
    const runs = (b: boolean, family = 'HY헤드라인M', text = 'Mag\u00a0ga') =>
      layoutText({
        body: {
          paragraphs: [
            {
              runs: [
                {
                  text,
                  fontFamily: family,
                  fontSize: 24,
                  bold: b,
                  letterSpacing: 2,
                },
              ],
            },
          ],
          insets: { l: 0, t: 0, r: 0, b: 0 },
        },
        boxWidthPx: 900,
        boxHeightPx: 90,
        metrics,
        vp: makeViewport({ cx: 12192000, cy: 6858000 }, 1280),
      }).lines[0]!.runs
    expect(runs(false)[0]!.setWidthPx).toBeUndefined()
    const [run] = runs(true)
    // The letters without the spacing that follows each of them
    expect(run!.setWidthPx).toBeCloseTo(run!.widthPx - 6 * run!.letterSpacingPx!, 6)
    expect(run!.setWidthPx).toBeLessThan(6 * 0.5 * run!.fontSizePx)
    // Letters that join are not pulled apart
    expect(runs(true, 'HY헤드라인M', 'سلام')[0]!.setWidthPx).toBeUndefined()
    // PowerPoint thickens a light face as any other
    expect(runs(true, 'KoPub돋움체 Light')[0]).toMatchObject({ bold: true })
  })
})
