import { describe, expect, it } from 'vitest'
import type { ChartModel } from '@genoffice/pptx-engine'
import { buildChartNode } from '../src/build-chart'
import { makeViewport, ptToPx } from '../src/coords'
import { HeuristicMetrics } from '../src/metrics'

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)
const metrics = new HeuristicMetrics()
const box = {
  x: 100,
  y: 100,
  w: 600,
  h: 400,
  centerX: 400,
  centerY: 300,
  rotationDeg: 0,
  flipH: false,
  flipV: false,
}

describe('scatter marker size', () => {
  it('draws markers at the series marker size in points', () => {
    const model: ChartModel = {
      kind: 'scatter',
      scatterStyle: 'marker',
      categories: [],
      series: [
        {
          xValues: [1, 2, 4, 5],
          values: [30, 90, 45, 80],
          marker: true,
          markerSizePt: 14,
        },
      ],
    }
    const node = buildChartNode('sm', 'sm', model, box, vp, metrics)!
    expect(node.markers).toHaveLength(4)
    const expectedR = Math.max(2, ptToPx(7, vp.scale))
    for (const marker of node.markers) expect(marker.r).toBeCloseTo(expectedR, 5)
  })

  it('keeps the default marker radius when the series has no size', () => {
    const model: ChartModel = {
      kind: 'scatter',
      scatterStyle: 'marker',
      categories: [],
      series: [{ xValues: [1, 2], values: [1, 2], marker: true }],
    }
    const node = buildChartNode('sdm', 'sdm', model, box, vp, metrics)!
    const defaultR = Math.max(2, ptToPx(3, vp.scale))
    expect(node.markers[0]!.r).toBeCloseTo(defaultR, 5)
  })
})
