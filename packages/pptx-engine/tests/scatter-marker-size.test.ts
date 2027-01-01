import { describe, expect, it } from 'vitest'
import { parseChartXml } from '../src/chart'

const scatterXml = (size: number) =>
  `<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:plotArea>` +
  `<c:scatterChart><c:scatterStyle val="lineMarker"/>` +
  `<c:ser><c:idx val="0"/>` +
  `<c:marker><c:symbol val="circle"/><c:size val="${size}"/></c:marker>` +
  `<c:xVal><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt>` +
  `<c:pt idx="1"><c:v>2</c:v></c:pt></c:numLit></c:xVal>` +
  `<c:yVal><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>30</c:v></c:pt>` +
  `<c:pt idx="1"><c:v>90</c:v></c:pt></c:numLit></c:yVal>` +
  `</c:ser></c:scatterChart></c:plotArea></c:chart></c:chartSpace>`

describe('scatter marker size', () => {
  it('reads c:marker/c:size onto the series', () => {
    const chart = parseChartXml(scatterXml(14))!
    expect(chart.series[0]!.marker).toBe(true)
    expect(chart.series[0]!.markerSizePt).toBe(14)
  })

  it('leaves markerSizePt unset when the marker has no size', () => {
    const xml = scatterXml(14).replace('<c:size val="14"/>', '')
    const chart = parseChartXml(xml)!
    expect(chart.series[0]!.markerSizePt).toBeUndefined()
  })
})
