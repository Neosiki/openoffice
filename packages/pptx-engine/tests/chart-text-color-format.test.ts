/**
 * A new chart may name its text color and the number format of its data
 * labels: the color goes into the chartSpace default text run, the format into
 * the data labels. Both read back, survive a rebuilding edit, and leave the
 * part exactly as before when unset.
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
  categories: ['North', 'South'],
  series: [{ name: 'Loans', values: [18200, 9400] }],
  offset: OFF,
}

const chartOf = (el: unknown) => (el as ChartElement).chart
const chartOn = (deck: { slides: Array<{ elements: Array<{ type: string }> }> }) =>
  deck.slides[0]!.elements.find((e) => e.type === 'chart')! as unknown as ChartElement & {
    id: string
  }

describe('chart text color', () => {
  it('writes the color as a solid fill of the chartSpace default text run, with the size', () => {
    const xml = buildChartSpaceXml({ ...DATA, textSizePt: 14, textColor: '#d4cfbf' }, 'rId1')
    expect(xml).toContain(
      '</c:chart><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1400"><a:solidFill><a:srgbClr val="D4CFBF"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:externalData',
    )
    expect(buildChartSpaceXml({ ...DATA, textColor: '#FFFFFF' })).toContain(
      '<a:defRPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:defRPr>',
    )
  })

  it('writes nothing for a missing color', () => {
    const plain = buildChartSpaceXml(DATA, 'rId1')
    expect(plain).not.toContain('<c:txPr>')
    expect(buildChartSpaceXml({ ...DATA, textColor: undefined }, 'rId1')).toBe(plain)
  })

  it('reads back as the default text color and survives save, reopen and a rebuilding edit', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(addChart(opened, 0, { ...DATA, textColor: '#D4CFBF' })).toBeTruthy()
    const reopened = await openPptx(await savePptx(opened))
    const el = chartOn(reopened.deck)
    expect(chartOf(el).defaultTextColor?.toUpperCase()).toBe('#D4CFBF')
    expect(
      editChartElement(reopened, 0, el.id, { series: [{ name: 'Loans', values: [5, 6] }] }),
    ).toBe(true)
    const saved = await savePptx(reopened)
    expect(chartOf(chartOn((await openPptx(saved)).deck)).defaultTextColor?.toUpperCase()).toBe(
      '#D4CFBF',
    )
    if (schemaGate) expect(await validatePptx(saved)).toEqual([])
  })

  it('a chart without a color keeps none through a rebuilding edit', async () => {
    const opened = await openPptx(await createBlankPptx())
    const added = addChart(opened, 0, DATA)!
    expect(editChartElement(opened, 0, added.elementId, { gridlines: true })).toBe(true)
    const back = await openPptx(await savePptx(opened))
    expect(chartOf(chartOn(back.deck)).defaultTextColor).toBeUndefined()
  })
})

describe('data label number format', () => {
  it('leads the data labels with an unlinked number format', () => {
    const xml = buildChartSpaceXml({ ...DATA, dataLabels: true, dataLabelFormat: '#,##0' })
    expect(xml).toContain(
      '<c:dLbls><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:showLegendKey val="0"/>',
    )
  })

  it('writes nothing without data labels, for "General" or for an empty or overlong code', () => {
    const withLabels = buildChartSpaceXml({ ...DATA, dataLabels: true })
    expect(withLabels).not.toContain('<c:numFmt')
    for (const code of ['General', '  ', 'x'.repeat(65)]) {
      expect(buildChartSpaceXml({ ...DATA, dataLabels: true, dataLabelFormat: code })).toBe(
        withLabels,
      )
    }
    expect(buildChartSpaceXml({ ...DATA, dataLabelFormat: '#,##0' })).toBe(buildChartSpaceXml(DATA))
  })

  it('escapes the code as an attribute', () => {
    expect(buildChartSpaceXml({ ...DATA, dataLabels: true, dataLabelFormat: '0"<명>"' })).toContain(
      'formatCode="0&quot;&lt;명&gt;&quot;"',
    )
  })

  it('reads back as the label format and survives save, reopen and a rebuilding edit', async () => {
    const opened = await openPptx(await createBlankPptx())
    expect(
      addChart(opened, 0, { ...DATA, dataLabels: true, dataLabelFormat: '#,##0' }),
    ).toBeTruthy()
    const reopened = await openPptx(await savePptx(opened))
    const el = chartOn(reopened.deck)
    expect(chartOf(el).dataLabelFmt).toBe('#,##0')
    expect(editChartElement(reopened, 0, el.id, { kind: 'line' })).toBe(true)
    const saved = await savePptx(reopened)
    expect(chartOf(chartOn((await openPptx(saved)).deck)).dataLabelFmt).toBe('#,##0')
    if (schemaGate) expect(await validatePptx(saved)).toEqual([])
  })

  it('the labels keep their own format beside the one of the value axis', async () => {
    const opened = await openPptx(await createBlankPptx())
    addChart(opened, 0, { ...DATA, dataLabels: true, dataLabelFormat: '#,##0' })
    const path = [...opened.archive.entries.keys()].find((k) =>
      /^ppt\/charts\/chart\d+\.xml$/.test(k),
    )!
    const xml = Buffer.from(opened.archive.entries.get(path)!).toString('utf8')
    opened.archive.entries.set(
      path,
      Buffer.from(
        xml.replace(
          '<c:axPos val="l"/>',
          '<c:axPos val="l"/><c:numFmt formatCode="0%" sourceLinked="1"/>',
        ),
        'utf8',
      ),
    )
    const reopened = await openPptx(await savePptx(opened))
    const el = chartOn(reopened.deck)
    expect(chartOf(el).dataLabelFmt).toBe('#,##0')
    expect(chartOf(el).valAxis?.numFmt).toBe('0%')
    expect(editChartElement(reopened, 0, el.id, { kind: 'line' })).toBe(true)
    const rebuilt = Buffer.from(reopened.archive.entries.get(path)!).toString('utf8')
    expect(rebuilt).toContain('<c:dLbls><c:numFmt formatCode="#,##0" sourceLinked="0"/>')
    expect(rebuilt).toContain('<c:axPos val="l"/><c:numFmt formatCode="0%" sourceLinked="0"/>')
  })
})

describe('rebuild of a theme-colored chart text', () => {
  it('keeps no fixed color for a chart-wide theme color', async () => {
    const opened = await openPptx(await createBlankPptx())
    addChart(opened, 0, { ...DATA, textSizePt: 14 })
    const path = [...opened.archive.entries.keys()].find((k) =>
      /^ppt\/charts\/chart\d+\.xml$/.test(k),
    )!
    const xml = Buffer.from(opened.archive.entries.get(path)!).toString('utf8')
    opened.archive.entries.set(
      path,
      Buffer.from(
        xml.replace(
          '<a:defRPr sz="1400"></a:defRPr>',
          '<a:defRPr sz="1400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr>',
        ),
        'utf8',
      ),
    )
    const reopened = await openPptx(await savePptx(opened))
    const el = chartOn(reopened.deck)
    expect(editChartElement(reopened, 0, el.id, { gridlines: true })).toBe(true)
    const rebuilt = Buffer.from(reopened.archive.entries.get(path)!).toString('utf8')
    expect(rebuilt).toContain('<a:defRPr sz="1400"></a:defRPr>')
    expect(rebuilt).not.toContain('<a:srgbClr val=')
  })
})
