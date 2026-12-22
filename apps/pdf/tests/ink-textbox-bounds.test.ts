/**
 * Where annotation text boxes may be (spec S9): a new box wraps at the page edge, a dragged
 * one stays on the page, a saved one under an unsaved turn opens at the width of its lines,
 * and pasted spaces the fonts lack become plain ones. The phone and the PC share these rules.
 */
import { describe, expect, it } from 'vitest'
import {
  buildFreeText,
  freeTextBox,
  freeTextRoom,
  freeTextViewBox,
  newFreeTextBox,
  plainFreeText,
} from '../src/renderer/ink/ink-text'
import {
  boxShiftInPage,
  editTextBoxOps,
  moveTextBoxOps,
  textBoxEditView,
  type TextBoxItem,
} from '../src/renderer/ink/ink-textbox'
import { geomDispSize, type PageGeom } from '../src/shared/page-geom'

const measure = (s: string) => s.length * 6
const page = (rot = 0, over: Partial<PageGeom> = {}): PageGeom => ({
  pw: 400,
  ph: 500,
  rot,
  ...over,
})
const pending = (rect: [number, number, number, number]): TextBoxItem => ({
  key: 'Pa',
  pageIndex: 0,
  source: { kind: 'pending', id: 'a' },
  rect,
  text: 'hi',
  style: { font: 'arial', fontSize: 10, bold: false, color: [0, 0, 0] },
  drawnByLayer: false,
})

const inside = (rect: readonly number[], geom: PageGeom) => {
  const b = freeTextViewBox(rect, geom)
  const { width, height } = geomDispSize(geom)
  return b.x > -1e-6 && b.y > -1e-6 && b.x + b.w < width + 1e-6 && b.y + b.h < height + 1e-6
}

describe('a new box', () => {
  const box = (text: string, at: [number, number], geom: PageGeom, width?: number) =>
    newFreeTextBox({ at, text, fontSize: 10, measure, geom, ...(width ? { width } : {}) })

  it('is the fitted box while it has room', () => {
    const geom = page()
    expect(box('abcde\nab', [200, 300], geom)).toEqual({
      rect: freeTextBox({ at: [200, 300], lineWidths: [30, 12], fontSize: 10, geom }),
      wraps: false,
    })
  })

  it.each([0, 90, 180, 270])('wraps at the shown right edge of a page turned by %i', (rot) => {
    const geom = page(rot, { x0: 20, y0: 30 })
    const { width } = geomDispSize(geom)
    const { rect, wraps } = box('word '.repeat(30), [200, 100], geom)
    expect(wraps).toBe(true)
    const shown = freeTextViewBox(rect, geom)
    expect(shown.x).toBeCloseTo(200)
    expect(shown.y).toBeCloseTo(100)
    expect(shown.x + shown.w).toBeCloseTo(width)
    expect(shown.h).toBeGreaterThan(3 * 12)
  })

  it('counts the room in points on a page with a user unit', () => {
    const geom = page(0, { userUnit: 2 })
    expect(freeTextRoom(200, geom)).toBe(100)
    const { rect } = box('word '.repeat(30), [200, 100], geom)
    expect(freeTextViewBox(rect, geom).widthPt).toBeCloseTo(100)
  })

  it('started in the bottom right corner fits on the page', () => {
    const geom = page()
    for (const text of ['ab', 'word '.repeat(30), 'a\nb\nc\nd'])
      expect(inside(box(text, [398, 499], geom).rect, geom)).toBe(true)
  })

  it('keeps a width the person set', () => {
    const geom = page()
    const { rect, wraps } = box('abcde abcde abcde', [200, 300], geom, 40)
    expect(wraps).toBe(true)
    expect(rect[2] - rect[0]).toBeCloseTo(40)
    expect(rect[3] - rect[1]).toBeCloseTo(3 * 12 + 4)
  })
})

describe('a dragged box', () => {
  const rect: [number, number, number, number] = [100, 100, 180, 140]

  it('moves by the drag while it stays on the page', () => {
    expect(boxShiftInPage(rect, 20, -30, page())).toEqual({ dx: 20, dy: -30 })
    expect(moveTextBoxOps(pending(rect), 20, -30, page())).toEqual(
      moveTextBoxOps(pending(rect), 20, -30),
    )
  })

  it.each([0, 90, 180, 270])('stops at every edge of a page turned by %i', (rot) => {
    const geom = page(rot, { x0: 20, y0: 30 })
    for (const [dx, dy] of [
      [900, 900],
      [-900, 900],
      [900, -900],
      [-900, -900],
    ] as const) {
      const kept = boxShiftInPage(rect, dx, dy, geom)
      const [x1, y1, x2, y2] = rect
      const to = [x1 + kept.dx, y1 + kept.dy, x2 + kept.dx, y2 + kept.dy]
      expect(inside(to, geom)).toBe(true)
    }
  })

  it('makes no change when it is at the edge already', () => {
    expect(moveTextBoxOps(pending([320, 100, 400, 140]), 50, 0, page())).toEqual([])
  })
})

describe('the box opened for editing', () => {
  const saved = (rect: [number, number, number, number]): TextBoxItem => ({
    ...pending(rect),
    key: 'S7',
    source: { kind: 'saved', annot: {} as never, move: null },
  })

  it('is the shown one, except a saved box on its side under an unsaved quarter turn', () => {
    const rect: [number, number, number, number] = [100, 300, 220, 330]
    expect(textBoxEditView(saved(rect), page(), 0)).toEqual(freeTextViewBox(rect, page()))
    expect(textBoxEditView(saved(rect), page(180), 180).widthPt).toBeCloseTo(120)
    expect(textBoxEditView(pending(rect), page(90), 90).widthPt).toBeCloseTo(30)
    const turned = textBoxEditView(saved(rect), page(90), 90)
    expect(turned.widthPt).toBeCloseTo(120)
    expect(turned.h).toBeCloseTo(30)
    // about the same middle
    const shown = freeTextViewBox(rect, page(90))
    expect(turned.x + turned.w / 2).toBeCloseTo(shown.x + shown.w / 2)
    expect(turned.y + turned.h / 2).toBeCloseTo(shown.y + shown.h / 2)
  })
})

describe('pasted spaces', () => {
  it('no font has become plain ones, in a new box and in a changed one', () => {
    const pasted = 'a\tb\u2009c\u202fd\u2028e\r\nf\ufeff\u200b'
    const plain = 'a b c d\ne\nf'
    expect(plainFreeText(pasted)).toBe(plain)
    // spaces the fonts have stay as they are
    expect(plainFreeText('a\u00a0b\u3000c')).toBe('a\u00a0b\u3000c')
    const style = { font: 'arial', fontSize: 10, bold: false, color: [0, 0, 0] } as const
    const rect: [number, number, number, number] = [0, 0, 50, 20]
    const built = buildFreeText({ ...style, color: [0, 0, 0], pageIndex: 0, text: pasted, rect })
    expect(built?.text).toBe(plain)
    const edit = editTextBoxOps(pending(rect), {
      text: pasted,
      rect,
      style: { ...style, color: [0, 0, 0] },
    })
    expect(edit.ops[0]).toMatchObject({ op: 'patchFreeText', patch: { text: plain } })
  })
})
