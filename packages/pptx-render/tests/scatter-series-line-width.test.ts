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

describe('scatter series line width', () => {
  it('draws the connecting line at the series c:ln width', () => {
    const model: ChartModel = {
      kind: 'scatter',
      scatterStyle: 'lineMarker',
      categories: [],
      series: [
        {
          name: 'Reference',
          color: '#333333',
          xValues: [1, 2, 4, 5],
          values: [75, 75, 75, 75],
          lineWidthPt: 4,
          marker: false,
        },
      ],
    }
    const node = buildChartNode('sw', 'sw', model, box, vp, metrics)!
    expect(node.polylines).toHaveLength(1)
    expect(node.polylines[0]!.widthPx).toBeCloseTo(Math.max(1, ptToPx(4, vp.scale)), 5)
  })

  it('keeps the default scatter line width when the series has none', () => {
    const withDefault: ChartModel = {
      kind: 'scatter',
      scatterStyle: 'lineMarker',
      categories: [],
      series: [{ xValues: [1, 2, 4], values: [10, 20, 15] }],
    }
    const node = buildChartNode('sdw', 'sdw', withDefault, box, vp, metrics)!
    expect(node.polylines[0]!.widthPx).toBeGreaterThan(0)
    expect(node.polylines[0]!.widthPx).not.toBeCloseTo(ptToPx(4, vp.scale), 5)
  })
})
