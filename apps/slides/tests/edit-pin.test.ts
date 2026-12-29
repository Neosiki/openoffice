// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlyphRun, TextLine } from '@genoffice/pptx-render'
import { pinPieces, unpinFar, type EditorPiece } from '../src/renderer/edit-pin'

/** Client rects by element: jsdom lays nothing out. */
const places = new Map<Element, { left: number; top: number; width: number; height: number }>()
const rectOf = (el: Element) => {
  const r = places.get(el) ?? { left: 0, top: 0, width: 0, height: 0 }
  return { ...r, right: r.left + r.width, bottom: r.top + r.height } as DOMRect
}

function setUp() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rectOf(this)
  })
  Range.prototype.getClientRects = function (this: Range) {
    const el = this.startContainer as Element
    return (places.has(el) ? [rectOf(el)] : []) as unknown as DOMRectList
  }
}

afterEach(() => {
  places.clear()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const run = (text: string, over: Partial<GlyphRun> = {}): GlyphRun =>
  ({
    text,
    x: 0,
    baselineY: 0,
    fontFamily: 'Pin Test',
    fontSizePx: 20,
    bold: false,
    italic: false,
    widthPx: 40,
    ...over,
  }) as GlyphRun

/** A frame 200px wide drawn at `zoom`, with one paragraph of a fragment for every run. */
function editor(
  runs: Array<{ run: GlyphRun; at: [number, number, number, number] }>,
  zoom = 1,
): { frame: HTMLElement; root: HTMLElement; pieces: EditorPiece[] } {
  const frame = document.createElement('div')
  frame.style.width = '200px'
  frame.style.transform = 'rotate(90deg)'
  const root = document.createElement('div')
  const para = document.createElement('div')
  const span = document.createElement('span')
  para.append(span)
  root.append(para)
  frame.append(root)
  document.body.append(frame)
  places.set(frame, { left: 10, top: 10, width: 200 * zoom, height: 100 * zoom })
  const line = { runs: runs.map((r) => r.run) } as unknown as TextLine
  const pieces = runs.map(({ run, at: [left, top, width, height] }) => {
    const el = document.createElement('span')
    el.textContent = run.text
    span.append(el)
    places.set(el, {
      left: 10 + left * zoom,
      top: 10 + top * zoom,
      width: width * zoom,
      height: height * zoom,
    })
    return { el, run, line }
  })
  return { frame, root, pieces }
}

describe('pinPieces', () => {
  it('moves each fragment onto the run it stands for, in pixels of the box', () => {
    setUp()
    const { frame, pieces } = editor(
      [
        { run: run('수업', { x: 0, baselineY: 24 }), at: [5, 6, 40, 20] },
        { run: run('자료', { x: 46, baselineY: 24 }), at: [51.8, 6, 40, 20] },
      ],
      2,
    )
    pinPieces(frame, pieces, 'level', { l: 5, t: 3 })
    // The first is where it was drawn across; the second 0.8px too far right. Down, the browser
    // stands both 21px above the baseline (no font box in jsdom: the top is the baseline)
    expect(pieces[0]!.el.style.left).toBe('0px')
    expect(parseFloat(pieces[1]!.el.style.left)).toBeCloseTo(-0.8, 6)
    for (const { el } of pieces) {
      expect(el.style.position).toBe('relative')
      expect(parseFloat(el.style.top)).toBeCloseTo(21, 6)
      expect(el.dataset.pinnedFar).toBeUndefined()
    }
    // measured level, and turned again afterwards
    expect(frame.style.transform).toBe('rotate(90deg)')
  })

  it('leaves alone what already stands there', () => {
    setUp()
    const { frame, pieces } = editor([
      { run: run('제목', { x: 3, baselineY: 7 }), at: [3, 7, 40, 20] },
    ])
    pinPieces(frame, pieces, 'level', { l: 0, t: 0 })
    expect(pieces[0]!.el.style.position).toBe('')
  })

  it('lets go of a fragment the flow has elsewhere once its paragraph is edited', () => {
    setUp()
    const { frame, root, pieces } = editor([
      { run: run('앞', { x: 0 }), at: [0.5, 0.5, 20, 20] },
      { run: run('탭 뒤', { x: 120 }), at: [60, 0.5, 40, 20] },
    ])
    pinPieces(frame, pieces, 'level', { l: 0, t: 0 })
    const [near, far] = pieces.map((p) => p.el) as [HTMLElement, HTMLElement]
    expect(near.dataset.pinnedFar).toBeUndefined()
    expect(far.dataset.pinnedFar).toBe('')
    expect(far.style.left).toBe('60px')
    const range = document.createRange()
    range.selectNodeContents(near)
    unpinFar(root, range)
    expect(far.style.left).toBe('')
    expect(far.dataset.pinnedFar).toBeUndefined()
    expect(near.style.left).toBe('-0.5px')
  })

  it('spreads the letters of a column by the steps they were laid out with', () => {
    setUp()
    // Three letters set 24px apart that the browser puts 20px apart
    const level = run('光瓶酒', { x: 4, widthPx: 72 })
    const drawn = [0, 1, 2].map((i) =>
      run('光瓶酒'[i]!, { x: 150, baselineY: 4 + 24 * i + 18, widthPx: 20, ascentPx: 18 }),
    )
    const { frame, pieces } = editor([{ run: level, at: [148, 4, 20, 60] }])
    pieces[0]!.el.style.letterSpacing = '1px'
    pieces[0]!.el.dataset.ownSpacing = ''
    pinPieces(
      frame,
      pieces,
      'columns',
      { l: 0, t: 0 },
      [{ runs: [level] } as unknown as TextLine],
      [{ runs: drawn } as unknown as TextLine],
    )
    const { style, dataset } = pieces[0]!.el
    expect(parseFloat(style.letterSpacing)).toBeCloseTo(1 + 4, 6)
    expect(parseFloat(dataset.ownSpacing!)).toBeCloseTo(4, 6)
    // the middle of the letters goes to the middle of the column
    expect(parseFloat(style.left)).toBeCloseTo(2, 6)
  })

  it('stands stacked letters in the middle of their column, on the baseline of their cell', () => {
    setUp()
    const letter = { x: 30, baselineY: 21, widthPx: 20 }
    const { frame, pieces } = editor([
      { run: run('가', { ...letter, faceDownPx: 18 }), at: [34, 1, 12, 20] },
      { run: run('나', letter), at: [30, 21, 20, 20] },
    ])
    pinPieces(frame, pieces, 'stack', { l: 0, t: 0 })
    expect(pieces[0]!.el.style.left).toBe('0px')
    // The browser put its origin 18px below the top of its cell, at 19
    expect(parseFloat(pieces[0]!.el.style.top)).toBeCloseTo(2, 6)
    // A face that does not say: at 0.88em
    expect(parseFloat(pieces[1]!.el.style.top)).toBeCloseTo(21 - (21 + 17.6), 6)
  })
})
