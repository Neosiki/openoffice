/**
 * A chart over a long column. Excel repeats all its cells in the chart's part
 * (541,909 rows: 49 MB); this app saves the references alone past
 * CHART_COPY_MAX_VALUES, and the cells tell the rest.
 */
import { describe, expect, it } from 'vitest'

import { buildChartVisual, withDefaultBarLabels } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { applyChartEdit } from '@genoffice/xlsx-gateway/gateway/xlsx-chart'
import { buildChartXml, type ChartAdd } from '@genoffice/xlsx-gateway/gateway/xlsx-drawing-add'

import {
  createEditJournal,
  recordChartEdit,
  recordVisualAdd,
  toSaveChartEdits,
  toSaveVisualAdds,
} from '../src/renderer/edit-journal'
import {
  CHART_COPY_MAX_VALUES,
  workbookChartEditSchema,
  workbookVisualAddSchema,
  type WorkbookVisualObject,
} from '../src/shared/desktop-api'

const LONG = CHART_COPY_MAX_VALUES / 2 + 1
const FITS = CHART_COPY_MAX_VALUES / 2

type ChartType = Parameters<typeof buildChartVisual>[0]['chartType']

/** The chart of a table: names in A, numbers in B, and no names when `named` is off. */
function charted(rows: number, chartType: ChartType = 'line', named = true): WorkbookVisualObject {
  const values = [
    named ? ['Name', 'Amount'] : ['Amount'],
    ...Array.from({ length: rows }, (_, at) => (named ? [`item ${at}`, at] : [at])),
  ]
  return buildChartVisual({
    id: 'added-chart-1',
    sheetId: 'sheet-1',
    sheetName: 'Data',
    chartType,
    dataRange: named ? `A1:B${rows + 1}` : `B1:B${rows + 1}`,
    values,
  })
}

/** What the save hands to the file, checked the way it is on its way there. */
function saved(visual: WorkbookVisualObject): NonNullable<ChartAdd> {
  const journal = createEditJournal()
  recordVisualAdd(journal, visual)
  const [add] = toSaveVisualAdds(journal)
  return workbookVisualAddSchema.parse(add).chart as ChartAdd
}

describe('saving a chart over a long column', () => {
  it('writes the references without a copy of the cells', () => {
    const [series] = saved(charted(LONG)).series
    expect(series).toMatchObject({
      values: [],
      categories: [],
      valuesRef: `'Data'!$B$2:$B$${LONG + 1}`,
      categoriesRef: `'Data'!$A$2:$A$${LONG + 1}`,
    })
    const xml = buildChartXml(saved(charted(LONG)))
    expect(xml).toContain(
      `<c:cat><c:strRef><c:f>'Data'!$A$2:$A$${LONG + 1}</c:f></c:strRef></c:cat>`,
    )
    expect(xml).toContain(
      `<c:val><c:numRef><c:f>'Data'!$B$2:$B$${LONG + 1}</c:f></c:numRef></c:val>`,
    )
    expect(xml).not.toContain('<c:pt ')
    expect(xml.length).toBeLessThan(3_000)
  })

  it('still copies what fits', () => {
    const [series] = saved(charted(FITS)).series
    expect(series!.values).toHaveLength(FITS)
    expect(series!.categories).toHaveLength(FITS)
    expect(buildChartXml(saved(charted(3)))).toContain('<c:numCache>')
  })

  it('leaves the numbering of rows without names to the reader', () => {
    const chart = saved(charted(CHART_COPY_MAX_VALUES, 'line', false))
    expect(chart.series[0]).toMatchObject({ values: [], categories: [] })
    expect(chart.series[0]!.categoriesRef).toBeUndefined()
    expect(buildChartXml(chart)).not.toContain('<c:cat>')
  })

  it('keeps values that no reference leads to', () => {
    const visual = charted(3)
    const loose = Array.from({ length: LONG }, (_, at) => at)
    visual.chart!.series.push({ name: 'Loose', values: loose, categories: [] })
    visual.chart!.series[0]!.categories = loose.map((at) => `x${at}`)
    const chart = saved(visual)
    expect(chart.series[0]).toMatchObject({ values: [], categories: [] })
    expect(chart.series[1]!.values).toHaveLength(LONG)
  })

  it('gives a scatter chart its two references', () => {
    const xml = buildChartXml(saved(charted(LONG, 'scatter')))
    expect(xml).toContain(
      `<c:xVal><c:numRef><c:f>'Data'!$A$2:$A$${LONG + 1}</c:f></c:numRef></c:xVal>`,
    )
    expect(xml).toContain(
      `<c:yVal><c:numRef><c:f>'Data'!$B$2:$B$${LONG + 1}</c:f></c:numRef></c:yVal>`,
    )
  })

  it('lets Excel color the slices of a pie nobody could tell apart', () => {
    expect(buildChartXml(saved(charted(20, 'pie'))).match(/<c:dPt>/g)).toHaveLength(20)
    expect(buildChartXml(saved(charted(5_000, 'pie')))).not.toContain('<c:dPt>')
  })
})

describe('labels on every bar', () => {
  it('are for charts whose bars have room for them', () => {
    expect(charted(48, 'column').chart!.dataLabels).toBe('value')
    expect(charted(49, 'column').chart!.dataLabels).toBeUndefined()
    const fromFile = (rows: number) =>
      withDefaultBarLabels({ ...charted(rows, 'line').chart!, chartTypes: ['barChart'] })
    expect(fromFile(48).dataLabels).toBe('value')
    expect(fromFile(49).dataLabels).toBeUndefined()
  })
})

describe('an edit of a chart in the file', () => {
  const FILE =
    '<c:chartSpace><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/><c:order val="0"/>' +
    '<c:cat><c:numRef><c:f>Data!$A$2:$A$3</c:f><c:numCache><c:formatCode>yyyy\\-mm\\-dd</c:formatCode>' +
    '<c:ptCount val="2"/><c:pt idx="0"><c:v>45000</c:v></c:pt><c:pt idx="1"><c:v>45001</c:v></c:pt></c:numCache></c:numRef></c:cat>' +
    '<c:val><c:numRef><c:f>Data!$B$2:$B$3</c:f><c:numCache><c:formatCode>0.00</c:formatCode>' +
    '<c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val>' +
    '</c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>'
  const long = Array.from({ length: LONG }, (_, at) => at)
  const edited = (edit: Parameters<typeof recordChartEdit>[2]): string => {
    const journal = createEditJournal()
    recordChartEdit(journal, 'xl/charts/chart1.xml', edit)
    const [wire] = toSaveChartEdits(journal)
    return applyChartEdit(FILE, workbookChartEditSchema.parse(wire))
  }

  it('drops the old copy, and keeps the number formats for the axes', () => {
    const xml = edited({
      series: [
        {
          index: 0,
          values: long,
          valuesRef: 'Data!$B$2:$B$50002',
          categories: long.map(String),
          categoriesRef: 'Data!$A$2:$A$50002',
        },
      ],
    })
    expect(xml).not.toContain('<c:pt ')
    expect(xml).toContain(
      '<c:numRef><c:f>Data!$A$2:$A$50002</c:f><c:numCache><c:formatCode>yyyy\\-mm\\-dd</c:formatCode></c:numCache></c:numRef>',
    )
    expect(xml).toContain(
      '<c:numRef><c:f>Data!$B$2:$B$50002</c:f><c:numCache><c:formatCode>0.00</c:formatCode></c:numCache></c:numRef>',
    )
  })

  it('writes a new set of series the same way', () => {
    const xml = edited({
      seriesSet: [
        {
          name: 'All',
          values: long,
          valuesRef: 'Data!$B$2:$B$50002',
          categories: long.map((at) => `row ${at}`),
          categoriesRef: 'Data!$A$2:$A$50002',
        },
      ],
    })
    expect(xml).toContain('<c:cat><c:strRef><c:f>Data!$A$2:$A$50002</c:f></c:strRef></c:cat>')
    expect(xml).toContain('<c:val><c:numRef><c:f>Data!$B$2:$B$50002</c:f></c:numRef></c:val>')
  })
})
