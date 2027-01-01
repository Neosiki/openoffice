// The colours the dark sheet is painted in. What reaches the canvas is in sheets-paint-chromium.
import { describe, expect, it } from 'vitest'
import {
  contrast,
  DARK_GRIDLINE,
  DARK_PAGE,
  darkColor,
  darkTextColor,
  READABLE,
} from '../src/renderer/editors/sheets/grid/darkCellContrast'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
const onDark = (text: string, fill: string | null) =>
  contrast(
    darkTextColor(rgb(text), fill ? rgb(fill) : null),
    fill ? darkColor(rgb(fill)) : DARK_PAGE,
  )

describe('text on a filled cell in the dark theme', () => {
  it.each([
    ['yellow', '#FFFF00'],
    ['orange', '#FFC000'],
    ['light green', '#92D050'],
    ['the green end of a colour scale', '#63BE7B'],
    ['the yellow middle of a colour scale', '#FFEB84'],
    ['the red end of a colour scale', '#F8696B'],
  ])('turns black text on %s dark', (_name, fill) => {
    expect(onDark('#000000', fill)).toBeGreaterThanOrEqual(READABLE)
  })

  it('takes black on yellow, orange and light green', () => {
    for (const fill of ['#FFFF00', '#FFC000', '#92D050']) {
      expect(darkTextColor(rgb('#000000'), rgb(fill))).toEqual([0, 0, 0])
    }
  })

  it('makes any text that is readable in the light theme readable', () => {
    const steps = [0, 51, 102, 153, 204, 255]
    const colors = steps.flatMap((r) => steps.flatMap((g) => steps.map((b): Rgb => [r, g, b])))
    const poor = colors.flatMap((fill) =>
      colors
        .filter((text) => contrast(text, fill) >= READABLE)
        .filter((text) => contrast(darkTextColor(text, fill), darkColor(fill)) < READABLE)
        .map((text) => `${text} on ${fill}`),
    )
    expect(poor).toEqual([])
  })

  it.each([
    ['bad', '#9C0006', '#FFC7CE'],
    ['good', '#006100', '#C6EFCE'],
    ['neutral', '#9C5700', '#FFEB9C'],
  ])('keeps the hue of Excel’s own "%s" rule', (_name, text, fill) => {
    const drawn = darkTextColor(rgb(text), rgb(fill))
    expect(onDark(text, fill)).toBeGreaterThanOrEqual(READABLE)
    expect(Math.max(...drawn) - Math.min(...drawn)).toBeGreaterThan(50)
  })

  it('leaves text hidden that has the colour of its fill', () => {
    expect(darkTextColor(rgb('#FFFF00'), rgb('#FFFF00'))).toEqual(darkColor(rgb('#FFFF00')))
    expect(darkTextColor(rgb('#FFFFFF'), null)).toEqual(DARK_PAGE)
    expect(darkTextColor(rgb('#FFFFFF'), rgb('#FFFFFF'))).toEqual(DARK_PAGE)
  })
})

describe('text on the page in the dark theme', () => {
  it('lightens blue until it reads, and it stays blue', () => {
    const [red, green, blue] = darkTextColor(rgb('#0000FF'), null)
    expect(onDark('#0000FF', null)).toBeGreaterThanOrEqual(READABLE)
    expect(blue - Math.max(red, green)).toBeGreaterThan(100)
  })

  it('treats a cell filled white as an empty one', () => {
    expect(darkColor(rgb('#FFFFFF'))).toEqual(DARK_PAGE)
    for (const text of ['#000000', '#0000FF', '#FF0000', '#808080']) {
      expect(darkTextColor(rgb(text), rgb('#FFFFFF'))).toEqual(darkTextColor(rgb(text), null))
      expect(onDark(text, null)).toBeGreaterThanOrEqual(READABLE)
    }
  })
})

it('draws gridlines that show on the page', () => {
  const light = contrast(rgb('#D6D8DB'), rgb('#FFFFFF'))
  expect(contrast(DARK_GRIDLINE, DARK_PAGE)).toBeGreaterThan(2)
  expect(contrast(DARK_GRIDLINE, DARK_PAGE)).toBeGreaterThan(light)
})
