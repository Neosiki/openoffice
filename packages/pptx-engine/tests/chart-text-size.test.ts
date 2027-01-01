/**
 * A new chart may name its text size: written once as the chartSpace default
 * text run, read back as the chart's default text size, and kept when the
 * chart is rebuilt by a data or style edit. Without the option the part is
 * written exactly as before.
 */
import { describe, expect, it } from 'vitest'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import {
  addChart,
  buildChartSpaceXml,
  createBlankPptx,
  editChartElement,
  openPptx,
  savePptx,
  type ChartElement,
  type NewChartOptions,
} from '../src/index'

const schemaGate = xmllintAvailable() || !!process.env.CI
const OFF = { x: 0, y: 0, cx: 4000000, cy: 3000000 }
const DATA: NewChartOptions = {
  kind: 'bar',
  categories: ['Q1', 'Q2'],
  series: [{ name: 'Sales', values: [3, 4] }],
  offset: OFF,
}

const chartOf = (el: unknown) => (el as ChartElement).chart
const chartOn = (deck: { slides: Array<{ elements: Array<{ type: string }> }> }) =>
  deck.slides[0]!.elements.find((e) => e.type === 'chart')! as unknown as ChartElement & {
    id: string
  }

describe('chart text size', () => {
  it('writes the size as the chartSpace default text run, after the chart and before its workbook', () => {
    const xml = buildChartSpaceXml({ ...DATA, textSizePt: 16 }, 'rId1')
    expect(xml).toContain(
      '</c:chart><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1600"></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:externalData',
    )
  })

  it('leaves the part as it was when no size is named', () => {
    const xml = buildChartSpaceXml(DATA, 'rId1')
    expect(xml).not.toContain('<c:txPr>')
    expect(buildChartSpaceXml({ ...DATA, textSizePt: undefined }, 'rId1')).toBe(xml)
  })

  it('rounds to the hundredth of a point the schema allows', () => {
    expect(buildChartSpaceXml({ ...DATA, textSizePt: 14.5 })).toContain('sz="1450"')
  })

  it('reads back as the default text size and survives save, reopen and a rebuilding edit', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(addChart(opened, 0, { ...DATA, textSizePt: 18 })).toBeTruthy()
    const reopened = await openPptx(await savePptx(opened))
    const el = chartOn(reopened.deck)
    expect(chartOf(el).defaultTextPt).toBe(18)

    expect(
      editChartElement(reopened, 0, el.id, {
        kind: 'line',
        series: [{ name: 'Sales', values: [5, 6] }],
        dataLabels: true,
      }),
    ).toBe(true)
    const saved = await savePptx(reopened)
    const back = await openPptx(saved)
    const edited = chartOn(back.deck)
    expect(chartOf(edited).defaultTextPt).toBe(18)
    if (schemaGate) expect(await validatePptx(saved)).toEqual([])
  })

  it('a chart without a size keeps none through a rebuilding edit', async () => {
    const opened = await openPptx(await createBlankPptx())
    const added = addChart(opened, 0, DATA)!
    expect(editChartElement(opened, 0, added.elementId, { gridlines: true })).toBe(true)
    const back = await openPptx(await savePptx(opened))
    expect(chartOf(chartOn(back.deck)).defaultTextPt).toBeUndefined()
  })
})
