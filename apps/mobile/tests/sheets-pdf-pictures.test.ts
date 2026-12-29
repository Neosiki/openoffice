// What the PDF of a sheet needs to know about its pictures: which part of one is opaque, which way
// a photo is turned, and what lies past the phone's grid.
import { describe, expect, it } from 'vitest'
import { beyondGrid } from '../src/renderer/editors/sheets/pdf/exportSheetPdf'
import { jpegOrientation } from '../src/renderer/editors/sheets/pdf/pdfSink'
import {
  opacityOf,
  PictureCovers,
  SOLID,
  type Cover,
} from '../src/renderer/editors/sheets/pdf/pictureCover'
import type { PrintWorksheet } from '../src/renderer/editors/sheets/pdf/pcPrintModules'

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
})
/** A picture lying straight over `at`. */
const over = (at: ReturnType<typeof box>, opacity = SOLID): Cover => ({
  toPicture: [1 / at.width, 0, 0, 1 / at.height, -at.left / at.width, -at.top / at.height],
  clip: at,
  opacity,
})

describe('what a picture hides', () => {
  it('hides what lies wholly under opaque pictures, alone or together', () => {
    const one = new PictureCovers([over(box(0, 0, 100, 40))])
    expect(one.hides(box(10, 10, 30, 12))).toBe('all')
    expect(one.hides(box(90, 10, 30, 12))).toBe('part')
    expect(one.hides(box(120, 10, 30, 12))).toBe('none')
    const two = new PictureCovers([over(box(0, 0, 50, 40)), over(box(50, 0, 50, 40))])
    expect(two.hides(box(40, 10, 20, 12))).toBe('all')
    const apart = new PictureCovers([over(box(0, 0, 50, 40)), over(box(53, 0, 50, 40))])
    expect(apart.hides(box(40, 10, 20, 12))).toBe('part')
  })

  it('looks at the picture itself, not the frame it is cut to or turned in', () => {
    const cut: Cover = { ...over(box(0, 0, 100, 40)), clip: box(0, 0, 20, 40) }
    expect(new PictureCovers([cut]).hides(box(5, 5, 10, 10))).toBe('all')
    expect(new PictureCovers([cut]).hides(box(40, 5, 10, 10))).toBe('none')
    // A square of side 100 standing on its corner at (100, 100): the corners of its frame are free.
    const s = Math.SQRT1_2 / 100
    const turned: Cover = {
      toPicture: [s, -s, s, s, 0.5 - 200 * s, 0.5],
      clip: box(0, 0, 200, 200),
      opacity: SOLID,
    }
    expect(new PictureCovers([turned]).hides(box(90, 90, 20, 20))).toBe('all')
    expect(new PictureCovers([turned]).hides(box(32, 32, 10, 10))).toBe('none')
  })

  it('takes a point for opaque only where nothing at all shows through', () => {
    const pixels = (alpha: (x: number, y: number) => number) => {
      const data = new Uint8ClampedArray(20 * 20 * 4)
      for (let y = 0; y < 20; y += 1)
        for (let x = 0; x < 20; x += 1) data[(y * 20 + x) * 4 + 3] = alpha(x, y)
      return data
    }
    expect(
      opacityOf(
        pixels(() => 255),
        20,
        20,
      ),
    ).toBe(SOLID)
    const faint = opacityOf(
      pixels(() => 200),
      20,
      20,
    )
    expect(faint.at(0.5, 0.5)).toBe(false)
    const half = opacityOf(
      pixels((x) => (x < 10 ? 255 : 0)),
      20,
      20,
    )
    expect(half.at(0.2, 0.5)).toBe(true)
    expect(half.at(0.8, 0.5)).toBe(false)
    const under = new PictureCovers([over(box(0, 0, 100, 40), half)])
    expect(under.hides(box(5, 5, 30, 10))).toBe('all')
    expect(under.hides(box(60, 5, 30, 10))).toBe('none')
    expect(under.hides(box(30, 5, 40, 10))).toBe('part')
  })
})

describe('the way a photo is turned', () => {
  const jpeg = (order: 'II' | 'MM', orientation: number, tag = 0x0112) => {
    const bytes = new Uint8Array(60)
    const view = new DataView(bytes.buffer)
    const little = order === 'II'
    bytes.set([0xff, 0xd8, 0xff, 0xe1], 0)
    view.setUint16(4, 34)
    bytes.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6)
    view.setUint16(12, little ? 0x4949 : 0x4d4d)
    view.setUint16(14, 42, little)
    view.setUint32(16, 8, little)
    view.setUint16(20, 1, little)
    view.setUint16(22, tag, little)
    view.setUint16(24, 3, little)
    view.setUint32(26, 1, little)
    view.setUint16(30, orientation, little)
    bytes.set([0xff, 0xda], 38)
    return bytes
  }
  it('is read in either byte order, and is upright without a note', () => {
    expect(jpegOrientation(jpeg('II', 6))).toBe(6)
    expect(jpegOrientation(jpeg('MM', 8))).toBe(8)
    expect(jpegOrientation(jpeg('MM', 1))).toBe(1)
    expect(jpegOrientation(jpeg('II', 6, 0x0110))).toBe(1)
    expect(jpegOrientation(jpeg('II', 99))).toBe(1)
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1)
    // Cut short, whatever it says.
    for (let end = 2; end < 60; end += 1) {
      expect(() => jpegOrientation(jpeg('II', 6).slice(0, end))).not.toThrow()
    }
  })
})

describe('past the end of the grid', () => {
  it('answers with empty cells and never asks the grid', () => {
    const asked: number[][] = []
    const grid = {
      getLastRow: () => 1,
      getLastColumn: () => 1,
      getRowHeight: () => 30,
      getColumnWidth: () => 90,
      getSheet: () => ({ getRowVisible: (row: number) => row !== 1, getColVisible: () => true }),
      getMergedRanges: () => [],
      getRange: (row: number, column: number, rows = 1, columns = 1) => {
        asked.push([row + rows, column + columns])
        const cells = Array.from({ length: rows }, (_, r) =>
          Array.from({ length: columns }, (_, c) => `${row + r},${column + c}`),
        )
        return {
          getCellStyleData: () => ({ bl: 1 }),
          getDisplayValues: () => cells,
          getValues: () => cells,
        }
      },
    } as unknown as PrintWorksheet
    const sheet = beyondGrid(grid, { rows: 3, columns: 2 })
    expect(sheet.getRange(1, 1, 4, 3).getDisplayValues()).toEqual([
      ['1,1', '', ''],
      ['2,1', '', ''],
      ['', '', ''],
      ['', '', ''],
    ])
    expect(sheet.getRange(5, 0, 1, 2).getValues()).toEqual([['', '']])
    expect(sheet.getRange(0, 0, 1, 2).getDisplayValues()).toEqual([['0,0', '0,1']])
    expect(sheet.getRange(9, 9).getCellStyleData()).toBeNull()
    expect(sheet.getRange(2, 1).getCellStyleData()).toEqual({ bl: 1 })
    expect([sheet.getRowHeight(2), sheet.getRowHeight(3)]).toEqual([30, 20])
    expect([sheet.getColumnWidth(1), sheet.getColumnWidth(2)]).toEqual([90, 64])
    expect([1, 3].map((row) => sheet.getSheet?.().getRowVisible(row))).toEqual([false, true])
    expect(asked.every(([row, column]) => row! <= 3 && column! <= 2)).toBe(true)
  })
})
