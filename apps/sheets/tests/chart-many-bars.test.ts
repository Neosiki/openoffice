import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { BarChart, LineChart } from '../src/renderer/WorkbookVisuals'

const series = (points: number, name = 'Amount') => ({
  name,
  categories: Array.from({ length: points }, (_, at) => `item ${at + 1}`),
  values: Array.from({ length: points }, (_, at) => 10 + (at % 5)),
})

const elements = (markup: string, tag: string): string[] => {
  const open = `<${tag} `
  return markup
    .split(open)
    .slice(1)
    .map((rest) => open + rest.slice(0, rest.indexOf('>')))
}
const attribute = (element: string, name: string): number =>
  Number(element.split(` ${name}="`)[1]?.split('"')[0])
const names = (markup: string): string[] =>
  markup
    .split('item')
    .slice(1)
    .map((rest) => rest.trim())

const bars = (seriesList: ReturnType<typeof series>[], isHorizontal = false): string =>
  renderToStaticMarkup(createElement(BarChart, { seriesList, isHorizontal }))

describe('a chart of hundreds of bars', () => {
  it('draws every column, none running into the next', () => {
    const markup = bars([series(300)])
    const columns = elements(markup, 'rect')
    expect(columns).toHaveLength(300)
    const slot = 480 / 300
    expect(attribute(columns[0]!, 'width')).toBeLessThanOrEqual(slot)
    expect(attribute(columns[1]!, 'x') - attribute(columns[0]!, 'x')).toBeCloseTo(slot, 6)
    expect(names(markup).length).toBeLessThan(25)
    expect(names(markup)[0]).toMatch(/(^|>)1</)
  })

  it('keeps the columns of several series in their own slot', () => {
    const columns = elements(bars(['a', 'b', 'c', 'd'].map((name) => series(100, name))), 'rect')
    expect(columns).toHaveLength(400)
    expect(attribute(columns[0]!, 'width') * 4).toBeLessThanOrEqual(480 / 100 + 1e-9)
  })

  it('names every n-th lying bar when the names would cover each other', () => {
    expect(names(bars([series(10)], true))).toHaveLength(10)
    const many = bars([series(150)], true)
    expect(elements(many, 'rect')).toHaveLength(150)
    expect(names(many).length).toBeLessThanOrEqual(30)
    expect(names(many).length).toBeGreaterThan(10)
  })

  it('leaves the columns of a small chart as they were', () => {
    // with a gap of 150% a column takes one of the 2.5 parts of its slot
    const [first] = elements(bars([series(48)]), 'rect')
    expect(attribute(first!, 'width')).toBeCloseTo(480 / 48 / 2.5, 6)
  })
})

describe('a trend line over thinned values', () => {
  it('runs between the ends it is given', () => {
    const line = { ...series(10), trendline: 'linear', trendEnds: [0, 14] as [number, number] }
    const markup = renderToStaticMarkup(createElement(LineChart, { seriesList: [line] }))
    const trend = elements(markup, 'line').find((one) => one.includes('stroke-dasharray'))
    expect(attribute(trend!, 'y1')).toBe(280)
    expect(attribute(trend!, 'y2')).toBeLessThan(80)
  })
})
