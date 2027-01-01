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

describe('radar chart majorUnit', () => {
  it('honors an explicit value-axis majorUnit instead of the automatic 20-step', () => {
    const model: ChartModel = {
      kind: 'radar',
      radarStyle: 'marker',
      categories: ['Listen', 'Speak', 'Read', 'Write'],
      series: [{ name: 'A', values: [30, 90, 45, 80] }],
      valAxis: { min: 0, max: 125, majorUnit: 25 },
    }
    const node = buildChartNode('ru', 'ru', model, box, vp, metrics)!
    const texts = node.labels.map((l) => l.text)
    expect(texts).toEqual(expect.arrayContaining(['0', '25', '50', '75', '100', '125']))
    expect(texts).not.toContain('20')
    expect(texts).not.toContain('40')
  })
})
