// Where pages stand: one below the other as before, two to a row, a cover first, and rows beside
// each other with a screen for each.
import { describe, expect, it } from 'vitest'
import {
  PDF_PAGE_GAP,
  PDF_SIDE_PAD,
  canFastScroll,
  computePageLayout,
  currentPageAt,
  fitPageScale,
  fitWidthScale,
  pageAt,
  pageLeft,
  renderWindow,
  visiblePageRange,
  type PdfArrangement,
  type PdfPageSize,
} from '../src/renderer/editors/pdf/view/layout'

const A4: PdfPageSize = { width: 600, height: 800 }
const WIDE: PdfPageSize = { width: 800, height: 600 }
const five = [A4, A4, A4, A4, A4]

const lay = (
  sizes: readonly PdfPageSize[],
  arrangement: PdfArrangement,
  { scale = 0.5, width = 700, height = 500 } = {},
) => computePageLayout(sizes, scale, width, arrangement, height)

describe('one below the other', () => {
  it('stands as it always did', () => {
    const layout = computePageLayout([A4, WIDE], 0.5, 700)
    expect(layout.tops).toEqual([8, 416])
    expect(layout.lefts).toEqual([200, 150])
    expect([layout.contentWidth, layout.contentHeight]).toEqual([700, 724])
    // a page wider than the view: the column grows with it and keeps the side pad
    const large = computePageLayout([A4], 2, 700)
    expect(pageLeft(large, 0)).toBe(PDF_SIDE_PAD)
    expect(large.contentWidth).toBe(1216)
  })
})

describe('two pages to a row', () => {
  it('puts odd pages left of the fold and even ones right of it', () => {
    const layout = lay(five, { spread: 'two', flow: 'down' })
    // 300 + 8 + 300 in 700
    expect(layout.lefts).toEqual([46, 354, 46, 354, 46])
    expect(layout.tops).toEqual([8, 8, 416, 416, 824])
    expect(layout.rows.map(({ first, last }) => [first, last])).toEqual([
      [0, 1],
      [2, 3],
      [4, 4],
    ])
  })

  it('starts with the cover on the right', () => {
    const layout = lay(five, { spread: 'cover', flow: 'down' })
    expect(layout.lefts).toEqual([354, 46, 354, 46, 354])
    expect(layout.rows.map(({ first, last }) => [first, last])).toEqual([
      [0, 0],
      [1, 2],
      [3, 4],
    ])
  })

  it('keeps the fold in one place with pages of other sizes, centred on each other', () => {
    const layout = lay([A4, WIDE, WIDE, A4], { spread: 'two', flow: 'down' }, { width: 900 })
    const fold = layout.lefts[1]! - PDF_PAGE_GAP
    expect(layout.lefts[0]! + layout.widths[0]!).toBe(fold)
    expect(layout.lefts[2]! + layout.widths[2]!).toBe(fold)
    expect(layout.lefts[3]!).toBe(fold + PDF_PAGE_GAP)
    const middle = (i: number) => layout.tops[i]! + layout.heights[i]! / 2
    expect(middle(0)).toBe(middle(1))
    expect(layout.lefts.every((x) => x >= PDF_SIDE_PAD)).toBe(true)
  })

  it('fits the width with both pages, and a document of one page alone', () => {
    const scale = fitWidthScale(five, 1000, 'two')
    const layout = lay(five, { spread: 'two', flow: 'down' }, { scale, width: 1000 })
    expect(layout.contentWidth).toBe(1000)
    expect(layout.lefts[0]).toBeLessThanOrEqual(PDF_SIDE_PAD + 1)
    expect(fitWidthScale([A4], 1000, 'cover')).toBe(fitWidthScale([A4], 1000))
    expect(lay([A4], { spread: 'cover', flow: 'down' }).lefts).toEqual([200])
  })

  it('counts both pages of a row as seen and finds the one under a finger', () => {
    const layout = lay(five, { spread: 'two', flow: 'down' })
    expect(visiblePageRange(layout, 0, 300)).toEqual({ first: 0, last: 1 })
    expect(visiblePageRange(layout, 300, 300)).toEqual({ first: 0, last: 3 })
    // in the space between two rows: the row after it, as before
    expect(visiblePageRange(layout, 409, 1)).toEqual({ first: 0, last: 1 })
    expect(currentPageAt(layout, 420, 300)).toBe(2)
    expect(pageAt(layout, 100, 500)).toBe(2)
    expect(pageAt(layout, 500, 500)).toBe(3)
    // beside the last page, where no page stands
    expect(pageAt(layout, 500, 900)).toBe(4)
    expect(renderWindow({ first: 2, last: 3 }, 5, 2)).toEqual({ first: 0, last: 4 })
  })
})

describe('a screen for each row', () => {
  const across: PdfArrangement = { spread: 'one', flow: 'across' }

  it('shows each page whole in the middle of its own screen', () => {
    const scale = fitPageScale([A4, WIDE], 700, 500)
    const layout = lay([A4, WIDE], across, { scale })
    expect(layout.contentWidth).toBe(1400)
    expect(layout.contentHeight).toBe(500)
    for (const i of [0, 1]) {
      expect(layout.lefts[i]! + layout.widths[i]! / 2).toBeCloseTo(350 + 700 * i, -1)
      expect(layout.tops[i]! + layout.heights[i]! / 2).toBeCloseTo(250, -1)
      expect(layout.heights[i]).toBeLessThanOrEqual(500 - PDF_PAGE_GAP * 2)
    }
    expect(canFastScroll(layout, 500)).toBe(false)
  })

  it('is on the page that fills most of the screen', () => {
    const layout = lay(five, across)
    expect(currentPageAt(layout, 0, 700)).toBe(0)
    expect(currentPageAt(layout, 340, 700)).toBe(0)
    expect(currentPageAt(layout, 360, 700)).toBe(1)
    expect(visiblePageRange(layout, 700, 700)).toEqual({ first: 1, last: 1 })
    expect(visiblePageRange(layout, 690, 700)).toEqual({ first: 0, last: 1 })
    expect(pageAt(layout, 720, 100)).toBe(1)
  })

  it('widens every screen with the zoom, so a page can be looked at from edge to edge', () => {
    const layout = lay(five, across, { scale: 2 })
    expect(layout.rows.map((r) => r.end - r.start)).toEqual([1216, 1216, 1216, 1216, 1216])
    expect(layout.lefts[1]).toBe(1216 + PDF_SIDE_PAD)
    expect(layout.contentHeight).toBe(1616)
  })

  it('takes two pages to a screen as well', () => {
    const layout = lay(five, { spread: 'cover', flow: 'across' })
    expect(layout.contentWidth).toBe(2100)
    expect(layout.lefts).toEqual([354, 746, 1054, 1446, 1754])
    expect(visiblePageRange(layout, 700, 700)).toEqual({ first: 1, last: 2 })
  })
})

it('has nothing to lay out without pages', () => {
  for (const flow of ['down', 'across'] as const) {
    const layout = lay([], { spread: 'two', flow })
    expect(layout.rows).toEqual([])
    expect(visiblePageRange(layout, 0, 100)).toBeNull()
    expect(currentPageAt(layout, 0, 100)).toBe(0)
    expect(pageAt(layout, 0, 0)).toBe(0)
  }
})
