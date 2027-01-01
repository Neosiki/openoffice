/**
 * An empty cell of a chart stays empty through every edit: the part, the embedded
 * workbook and the data the edit window reads. It used to come back as 0, a figure
 * nobody gave.
 */
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import {
  addChart,
  createBlankPptx,
  editChartElement,
  getChartElementData,
  openPptx,
  savePptx,
  type ChartElement,
  type NewChartKind,
  type OpenedPptx,
} from '../src/index'

const schemaGate = xmllintAvailable() || !!process.env.CI
const OFF = { x: 0, y: 0, cx: 4000000, cy: 3000000 }
const YEARS = ['2020', '2021', '2022', '2023']
const chartOn = (opened: OpenedPptx) =>
  opened.deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement & { id: string }
const dataOf = (opened: OpenedPptx) =>
  getChartElementData(opened.deck.slides[0]!, chartOn(opened).id, opened)!
const PART = 'ppt/charts/chart1.xml'

async function deckWith(
  kind: NewChartKind,
  series: Array<{ name: string; values: Array<number | null> }>,
  categories = YEARS,
): Promise<OpenedPptx> {
  const opened = await openPptx(await createBlankPptx())
  expect(addChart(opened, 0, { kind, categories, series, offset: OFF })).toBeTruthy()
  return openPptx(await savePptx(opened))
}

/** Saves, checks the file, and opens it again */
async function reopened(opened: OpenedPptx): Promise<OpenedPptx> {
  const saved = await savePptx(opened)
  if (schemaGate) expect(await validatePptx(saved)).toEqual([])
  return openPptx(saved)
}

/** The cells of the workbook "Edit Data" opens, by reference */
async function workbookCells(opened: OpenedPptx): Promise<Record<string, string>> {
  const path = [...opened.archive.entries.keys()].find((p) => p.startsWith('ppt/embeddings/'))!
  const zip = await JSZip.loadAsync(opened.archive.entries.get(path)!)
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  return Object.fromEntries(
    [...xml.matchAll(/<c r="([A-Z]+\d+)"(?: t="s")?><v>([^<]*)<\/v>/g)].map((m) => [m[1]!, m[2]!]),
  )
}

const GAPPED = [{ name: 'Sales', values: [3, null, 5, 0] }]

describe('empty cells of a chart', () => {
  it.each<NewChartKind>(['line', 'bar', 'barStacked', 'area', 'pie', 'bar3D'])(
    'a %s chart keeps them when only its look changes',
    async (kind) => {
      const opened = await deckWith(kind, GAPPED)
      expect(editChartElement(opened, 0, chartOn(opened).id, { legendPos: 'r' })).toBe(true)
      const back = await reopened(opened)
      expect(chartOn(back).chart.series[0]!.values).toEqual([3, null, 5, 0])
      // the 0 somebody typed is a cell, the empty one is not
      const cells = await workbookCells(back)
      expect(cells.B2).toBe('3')
      expect(cells.B3).toBeUndefined()
      expect(cells.B5).toBe('0')
    },
  )

  it('keeps them when the type changes', async () => {
    const opened = await deckWith('line', GAPPED)
    expect(editChartElement(opened, 0, chartOn(opened).id, { kind: 'bar' })).toBe(true)
    const back = await reopened(opened)
    expect(chartOn(back).chart.kind).toBe('bar')
    expect(chartOn(back).chart.series[0]!.values).toEqual([3, null, 5, 0])
  })

  it('reads them as null for the data window, and takes null back', async () => {
    const opened = await deckWith('line', GAPPED)
    const data = dataOf(opened)
    expect(data.series[0]!.values).toEqual([3, null, 5, 0])
    const series = [{ name: 'Sales', values: [3, null, 7, null] }]
    expect(
      editChartElement(opened, 0, chartOn(opened).id, { categories: data.categories, series }),
    ).toBe(true)
    expect(chartOn(await reopened(opened)).chart.series[0]!.values).toEqual([3, null, 7, null])
  })

  it('keeps them when rows and columns change places', async () => {
    const opened = await deckWith(
      'line',
      [
        { name: 'A', values: [1, null] },
        { name: 'B', values: [null, 4] },
      ],
      ['x', 'y'],
    )
    expect(editChartElement(opened, 0, chartOn(opened).id, { switchRowCol: true })).toBe(true)
    const { categories, series } = dataOf(await reopened(opened))
    expect(categories).toEqual(['A', 'B'])
    expect(series).toEqual([
      { name: 'x', values: [1, null] },
      { name: 'y', values: [null, 4] },
    ])
  })

  it('a scatter and a bubble chart keep an empty X, Y and size', async () => {
    const scatter = await deckWith(
      'scatter',
      [{ name: 'Y', values: [2, null, 4] }],
      ['1.5', '2.5', ''],
    )
    expect(editChartElement(scatter, 0, chartOn(scatter).id, { gridlines: true })).toBe(true)
    const s = await reopened(scatter)
    expect(chartOn(s).chart.series[0]).toMatchObject({
      xValues: [1.5, 2.5, null],
      values: [2, null, 4],
    })
    expect((await workbookCells(s)).A4).toBeUndefined()

    const bubble = await deckWith(
      'bubble',
      [
        { name: 'Y', values: [2, null, 4] },
        { name: 'Size', values: [10, 20, null] },
      ],
      ['1', '2', '3'],
    )
    expect(editChartElement(bubble, 0, chartOn(bubble).id, { gridlines: true })).toBe(true)
    expect(chartOn(await reopened(bubble)).chart.series[0]).toMatchObject({
      values: [2, null, 4],
      bubbleSizes: [10, 20, null],
    })
  })

  it.each(['zero', 'span', null] as const)(
    'keeps what the file says to draw there (%s)',
    async (blanks) => {
      const opened = await deckWith('line', GAPPED)
      const own = '<c:dispBlanksAs val="gap"/>'
      const xml = opened.archive.readText(PART)!
      expect(xml).toContain(own)
      opened.archive.entries.set(
        PART,
        Buffer.from(xml.replace(own, blanks ? `<c:dispBlanksAs val="${blanks}"/>` : '')),
      )
      expect(editChartElement(opened, 0, chartOn(opened).id, { legendPos: 'r' })).toBe(true)
      const after = (await reopened(opened)).archive.readText(PART)!
      if (blanks) expect(after).toContain(`<c:dispBlanksAs val="${blanks}"/>`)
      else expect(after).not.toContain('dispBlanksAs')
    },
  )

  it('a chart with no empty cell is written as before', async () => {
    const full = [{ name: 'Sales', values: [3, 4, 5, 0] }]
    const opened = await deckWith('line', full)
    expect(editChartElement(opened, 0, chartOn(opened).id, { legendPos: 'b' })).toBe(true)
    const once = opened.archive.readText(PART)!
    expect(once).toContain('<c:dispBlanksAs val="gap"/>')
    expect(chartOn(await reopened(opened)).chart.series[0]!.values).toEqual([3, 4, 5, 0])
  })
})
