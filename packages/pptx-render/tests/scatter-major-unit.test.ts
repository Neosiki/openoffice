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

const scatter = (axes: Pick<ChartModel, 'valAxis' | 'catAxis'>): ChartModel => ({
  kind: 'scatter',
  scatterStyle: 'marker',
  categories: [],
  series: [{ name: 'Y', xValues: [1, 2, 4, 5], values: [30, 90, 45, 80] }],
  ...axes,
})

describe('scatter chart majorUnit', () => {
  it('honors an explicit Y-axis majorUnit instead of the automatic 20-step', () => {
    const node = buildChartNode(
      'sy',
      'sy',
      scatter({
        valAxis: { min: 0, max: 125, majorUnit: 25 },
        catAxis: { min: 0, max: 6 },
      }),
      box,
      vp,
      metrics,
    )!
    const texts = node.labels.map((l) => l.text)
    expect(texts).toEqual(expect.arrayContaining(['0', '25', '50', '75', '100', '125']))
    expect(texts).not.toContain('20')
    expect(texts).not.toContain('40')
  })

  it('honors an explicit X-axis majorUnit on a scatter chart', () => {
    const node = buildChartNode(
      'sx',
      'sx',
      scatter({
        valAxis: { min: 0, max: 100 },
        catAxis: { min: 0, max: 12, majorUnit: 3 },
      }),
      box,
      vp,
      metrics,
    )!
    const texts = node.labels.map((l) => l.text)
    expect(texts).toEqual(expect.arrayContaining(['0', '3', '6', '9', '12']))
    expect(texts).not.toContain('2')
    expect(texts).not.toContain('4')
  })
})
