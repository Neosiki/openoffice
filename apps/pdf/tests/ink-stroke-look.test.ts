// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { addInkAnnot } from '../src/main/ink-annot'
import type { PageGeom } from '../src/shared/page-geom'
import {
  buildInkStroke,
  inkOutlineFromWidths,
  type InkDrawing,
  type PenSample,
} from '../src/renderer/ink/ink-stroke'

/**
 * What the fountain pen leaves on paper once the stroke is finished: pressure along straight
 * strokes, and full width where the pen goes back the way it came. Measured on the outline
 * (filled with the nonzero rule, as the page and the saved appearance fill it) and on the
 * saved annotation as a reader draws it.
 */

const geom: PageGeom = { pw: 300, ph: 400, rot: 0 }

/** A stroke through the corners at a steady 240 Hz, `pressure` by the share already drawn. */
function samples(corners: number[][], pressure: (u: number) => number): PenSample[] {
  const out: PenSample[] = []
  const perLeg = 24
  const legs = corners.length - 1
  for (let i = 0; i <= legs * perLeg; i++) {
    const leg = Math.min(Math.floor(i / perLeg), legs - 1)
    const t = i / perLeg - leg
    const [a, b] = [corners[leg]!, corners[leg + 1]!]
    const x = a[0]! + (b[0]! - a[0]!) * t
    const y = a[1]! + (b[1]! - a[1]!) * t
    out.push({ x, y, t: (i * 1000) / 240, p: pressure(i / (legs * perLeg)) })
  }
  return out
}

const written = (points: PenSample[]): InkDrawing =>
  buildInkStroke({
    tool: 'fountain',
    samples: points,
    width: 2,
    color: [0, 0, 0],
    geom,
    scale: 1,
    usePressure: true,
  })!

/** Inked length of the segment `from`–`to` (page view units) under the nonzero rule. */
function inked(outline: number[], from: number[], to: number[]): number {
  const n = 400
  let hits = 0
  for (let k = 0; k <= n; k++) {
    const x = from[0]! + ((to[0]! - from[0]!) * k) / n
    const y = geom.ph - (from[1]! + ((to[1]! - from[1]!) * k) / n)
    let winding = 0
    for (let i = 0; i < outline.length; i += 2) {
      const j = (i + 2) % outline.length
      const [ax, ay, bx, by] = [outline[i]!, outline[i + 1]!, outline[j]!, outline[j + 1]!]
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay))
        winding += by > ay ? 1 : -1
    }
    if (winding !== 0) hits++
  }
  return (hits / n) * Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!)
}

describe('the finished fountain stroke', () => {
  it('swells with the pressure along a straight stroke', () => {
    const swell = written(
      samples(
        [
          [100, 100],
          [130, 100],
        ],
        (u) => 0.05 + 0.95 * Math.sin(Math.PI * u),
      ),
    )
    const at = (x: number) => inked(swell.outlines![0]!, [x, 95], [x, 105])
    expect(at(115)).toBeGreaterThan(1.85)
    expect(at(107)).toBeGreaterThan(1.4)
    expect(at(101)).toBeLessThan(1.2)
    // and stays light: a handful of points, one width for each
    expect(swell.paths[0]!.length / 2).toBeLessThan(20)
    expect(swell.widths![0]).toHaveLength(swell.paths[0]!.length / 2)
  })

  it('keeps an even straight stroke at its two ends', () => {
    const even = written(
      samples(
        [
          [100, 100],
          [130, 100],
        ],
        () => 0.7,
      ),
    )
    expect(even.paths[0]).toHaveLength(4)
  })

  it('keeps its width down to the turn when the pen goes back up', () => {
    const backUp = written(
      samples(
        [
          [100, 100],
          [100, 124],
          [100.3, 100],
        ],
        () => 0.7,
      ),
    )
    // pressure 0.7 with width 2 is a line of 1.64
    for (const y of [103, 109, 115, 119, 121])
      expect(inked(backUp.outlines![0]!, [95, y], [105, y])).toBeGreaterThan(1.6)
    // the outline rebuilt from the saved widths (after a partial erase, a color change) too
    const again = inkOutlineFromWidths(backUp.paths[0]!, backUp.widths![0]!, 2)
    for (const y of [103, 115, 121]) expect(inked(again, [95, y], [105, y])).toBeGreaterThan(1.6)
  })

  it('is filled without holes in the saved annotation', async () => {
    // scribbling back and forth, each leg over the last one
    const scribble = written(
      samples(
        [
          [40, 40],
          [80, 40.8],
          [40, 41.6],
          [80, 42.4],
          [40, 43.2],
          [80, 44],
          [40, 44.8],
          [80, 45.6],
        ],
        () => 1,
      ).map((s) => ({ ...s, t: s.t * 4 })),
    )
    const doc = await PDFDocument.create()
    const page = doc.addPage([geom.pw, geom.ph])
    addInkAnnot(doc, page, { ...scribble, color: [0, 0, 0] }, { author: 'A' })
    const task = getDocument({ data: await doc.save(), verbosity: 0 })
    try {
      const pdf = await task.promise
      const viewport = (await pdf.getPage(1)).getViewport({ scale: 4 })
      const canvas = createCanvas(viewport.width, viewport.height)
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await (
        await pdf.getPage(1)
      ).render({
        canvasContext: context as unknown as CanvasRenderingContext2D,
        canvas: null,
        viewport,
        annotationMode: AnnotationMode.ENABLE,
      }).promise
      // between the first and the last leg everything is ink
      const { data } = context.getImageData(45 * 4, 41 * 4, 30 * 4, 4 * 4)
      let lightest = 0
      for (let i = 0; i < data.length; i += 4) lightest = Math.max(lightest, data[i]!)
      expect(lightest).toBeLessThan(40)
    } finally {
      await task.destroy()
    }
  })
})
