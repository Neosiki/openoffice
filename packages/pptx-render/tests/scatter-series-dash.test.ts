import { describe, expect, it } from 'vitest'
import type { ChartModel } from '@genoffice/pptx-engine'
import { buildChartNode } from '../src/build-chart'
import { makeViewport } from '../src/coords'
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

describe('scatter series dash', () => {
  it('draws a dashed connecting line when the series carries prstDash', () => {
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
          dash: 'dash',
          marker: false,
        },
      ],
      valAxis: { min: 0, max: 125 },
      catAxis: { min: 0, max: 6 },
    }
    const node = buildChartNode('sd', 'sd', model, box, vp, metrics)!
    expect(node.polylines).toHaveLength(1)
    expect(node.polylines[0]!.dash).toEqual(expect.any(Array))
    expect(node.polylines[0]!.dash!.length).toBeGreaterThan(0)
  })

  it('leaves a solid scatter series undashed', () => {
    const model: ChartModel = {
      kind: 'scatter',
      scatterStyle: 'lineMarker',
      categories: [],
      series: [{ xValues: [1, 2, 4], values: [10, 20, 15] }],
    }
    const node = buildChartNode('ss', 'ss', model, box, vp, metrics)!
    expect(node.polylines[0]!.dash).toBeUndefined()
  })
})
