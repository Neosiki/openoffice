import { describe, it, expect } from 'vitest'
import { createBlankPptx, openPptx, savePptx, type ChartElement } from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

const BASE = {
  op: 'addChart',
  target: { slide: 0 },
  kind: 'doughnut',
  categories: ['A', 'B'],
  series: [{ name: 'Share', values: [60, 40] }],
  offset: { x: 0, y: 0, cx: 4000000, cy: 3000000 },
}

const chartOf = async (bytes: Uint8Array) =>
  ((await openPptx(bytes)).deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement)
    .chart

// addChart carries the chart's text size and its element toggles in the same op,
// so a chart lands styled in one step instead of a follow-up rebuild.
describe('addChart style fields', () => {
  it('writes the text size, labels, axis titles and slice colors it is given', async () => {
    const opened = await openPptx(await createBlankPptx())
    const r = runTxn(opened, {
      ops: [
        {
          ...BASE,
          textSizePt: 16,
          legendPos: 'none',
          dataLabels: true,
          pointColors: [['#112233', '#445566']],
        },
      ],
    })
    expect(r.applied).toBe(true)
    const chart = await chartOf(await savePptx(opened))
    expect(chart.defaultTextPt).toBe(16)
    expect(chart.legendPos ?? null).toBeNull()
    expect(chart.dataLabels).toBeTruthy()
    expect(chart.series[0]!.pointColors?.slice(0, 2).map((c) => c?.toUpperCase())).toEqual([
      '#112233',
      '#445566',
    ])
  })

  it('writes the text color and the data-label number format it is given', async () => {
    const opened = await openPptx(await createBlankPptx())
    const r = runTxn(opened, {
      ops: [{ ...BASE, dataLabels: true, textColor: '#D4CFBF', dataLabelFormat: '#,##0' }],
    })
    expect(r.applied).toBe(true)
    const chart = await chartOf(await savePptx(opened))
    expect(chart.defaultTextColor?.toUpperCase()).toBe('#D4CFBF')
    expect(chart.dataLabelFmt).toBe('#,##0')
  })

  it('without the new fields the chart is written as before', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(runTxn(opened, { ops: [BASE] }).applied).toBe(true)
    const chart = await chartOf(await savePptx(opened))
    expect(chart.defaultTextPt).toBeUndefined()
    expect(chart.dataLabels).toBeFalsy()
  })

  it.each([
    [{ textSizePt: 0 }, 'textSizePt'],
    [{ textSizePt: 'big' }, 'textSizePt'],
    [{ legendPos: 'middle' }, 'legendPos'],
    [{ pointColors: [['red']] }, 'pointColors'],
    [{ textColor: 'white' }, 'textColor'],
    [{ dataLabelFormat: '' }, 'dataLabelFormat'],
    [{ dataLabelFormat: 7 }, 'dataLabelFormat'],
  ])('refuses %j', async (extra, field) => {
    const opened = await openPptx(await createBlankPptx())
    const r = runTxn(opened, { ops: [{ ...BASE, ...extra }] })
    expect(r.applied).toBe(false)
    expect(JSON.stringify(r)).toContain(field)
  })
})
