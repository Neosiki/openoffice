/**
 * A chart's own words (its titles, what is typed into it) and the items and numbers it
 * keeps from the cells it was made of.
 */
import type { OfficeFile } from './ooxml'
import { dateKindOf, readSerial } from './sheet-dates'
import { readStory, Story } from './story'
import type { PlaceWhere } from './types'
import { UnitList, unitSource, withCopies } from './unit-list'
import { textOf, type Piece, type UnitSource } from './units'
import { scanXml, type ElementHandler } from './xml-text'

/** One item or number a chart keeps from a cell */
export interface ChartPoint {
  pieces: Piece[]
  /** what it reads as; a date for a number shown as one */
  text: string
  /** its place among the points of the cells it comes from */
  index: number
  /** which column of headings it is in, the innermost first, when there are several */
  level: number
}

/** The points that come from one range of cells, as the chart names it: `Sheet1!$A$2:$A$5` */
export interface ChartRange {
  formula: string
  levels: number
  points: ChartPoint[]
}

/** What becomes of the points of a range; the units they make, if any */
export type OnRange = (range: ChartRange) => UnitSource[]

/** The points as units that are only shown: a workbook inside the document holds them too */
export function shownPoints(where: PlaceWhere): OnRange {
  return ({ points }) =>
    points.map(({ text }) => unitSource([{ fixed: text }], { where, manual: 'chart-data' }))
}

/** Reads one chart. What its cells give goes to `onRange`; the rest is typed into the chart. */
export function readChart(
  part: string,
  xml: string,
  where: PlaceWhere,
  onRange: OnRange,
): UnitSource[] {
  const list = new UnitList()
  /** what is typed into the chart itself, with no cell behind it */
  const typed: UnitSource[] = []
  const story = new Story(part, xml, where, list, { keepsName: true, fieldReason: 'chart-data' })
  const { elements } = story

  let range: (ChartRange & { format?: string; isNumeric: boolean }) | null = null
  let point = { index: 0, format: undefined as string | undefined }
  let from1904 = false

  const cells = (isNumeric: boolean): ElementHandler => ({
    open: () => (range = { formula: '', levels: 0, points: [], isNumeric }),
    close: () => {
      if (!range) return
      const { formula, points, levels } = range
      if (formula) list.addAll(onRange({ formula, points, levels: Math.max(1, levels) }))
      else if (range.isNumeric) list.addAll(shownPoints(where)(range))
      else typed.push(...points.map(({ pieces }) => unitSource(pieces, { where })))
      range = null
    },
  })
  const readable = (text: string, format: string | undefined) => {
    const kind = format === undefined ? null : dateKindOf(format)
    return (kind && readSerial(Number(text), kind, from1904)?.text) ?? text
  }
  const value = story.textElement((pieces) => {
    if (pieces.length === 0) return
    if (!range) {
      typed.push(unitSource(pieces, { where }))
      return
    }
    const text = readable(textOf(pieces), point.format ?? range.format)
    range.points.push({ pieces, text, index: point.index, level: Math.max(0, range.levels - 1) })
  })
  const beginPoint: ElementHandler['open'] = (tag) => {
    point = { index: Number(tag.attr('idx') ?? 0), format: tag.attr('formatCode') }
  }

  elements['c:date1904'] = {
    open: (tag) => (from1904 = !/^(?:0|false)$/.test(tag.attr('val') ?? '1')),
  }
  for (const name of ['c:strRef', 'c:multiLvlStrRef', 'c:strLit', 'c15:datalabelsRange']) {
    elements[name] = cells(false)
  }
  for (const name of ['cx:strDim', 'cx:txData']) elements[name] = cells(false)
  for (const name of ['c:numRef', 'c:numLit', 'cx:numDim']) elements[name] = cells(true)
  for (const name of ['c:f', 'c15:f', 'cx:f']) {
    elements[name] = story.textElement((pieces) => {
      if (range) range.formula = textOf(pieces)
    })
  }
  elements['c:formatCode'] = story.textElement((pieces) => {
    if (range) range.format = textOf(pieces)
  })
  for (const name of ['c:lvl', 'cx:lvl']) {
    elements[name] = {
      open: (tag) => {
        if (!range) return
        range.levels++
        range.format = tag.attr('formatCode') ?? range.format
      },
    }
  }
  elements['c:pt'] = { open: beginPoint }
  elements['c:v'] = value
  elements['cx:v'] = value
  elements['cx:pt'] = {
    open: (tag) => {
      beginPoint(tag)
      value.open!(tag)
    },
    close: value.close,
  }
  scanXml(xml, story)
  // the newer charts write a typed title twice, as a value and as the text to show
  return withCopies(typed, list.done())
}

/** The charts a part shows, with what is drawn over them */
export function readCharts(
  file: OfficeFile,
  owner: string,
  where: PlaceWhere,
  list: UnitList,
  onRange: OnRange,
): void {
  for (const chart of [...file.related(owner, 'chart'), ...file.related(owner, 'chartEx')]) {
    if (!list.claim(chart)) continue
    list.addAll(readChart(chart, file.xml(chart), where, onRange))
    for (const shapes of file.related(chart, 'chartUserShapes')) {
      if (list.claim(shapes)) readStory(shapes, file.xml(shapes), where, list, { keepsName: true })
    }
  }
}
