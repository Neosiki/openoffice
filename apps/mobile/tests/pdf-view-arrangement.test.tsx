// The viewer with two pages to a row and with a screen for each row: jumps, turns and zooms go
// along the way the rows go, and the page on screen stays when the arrangement or the window
// changes. The snapping itself is the browser's.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfArrangement } from '../src/renderer/editors/pdf/view/layout'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import {
  INITIAL_PDF_VIEW_STATE,
  PdfViewer,
  type PdfViewerHandle,
  type PdfViewState,
} from '../src/renderer/editors/pdf/view/PdfViewer'

let viewWidth = 800
const VIEW_H = 600
const PAGES = 9

let root: Root | null = null
let host: HTMLElement
let view: PdfViewState
let current = -1
const viewer = createRef<PdfViewerHandle>()
/** Where the view was asked to glide to (jsdom has no scrollTo). */
let glides: number[] = []

const q = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)!
const scroller = () => q('[data-testid="pdf-scroll"]')
const px = (value: string) => Number.parseFloat(value)
const pageBox = (i: number) => {
  const s = q(`.m-pdf-page[data-page="${i}"]`).style
  return { left: px(s.left), top: px(s.top), width: px(s.width), height: px(s.height) }
}
const drawn = () =>
  [...host.querySelectorAll<HTMLElement>('.m-pdf-page[data-rendered="true"]')].map((el) =>
    Number(el.dataset.page),
  )

const page = {
  rotate: 0,
  getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
  render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  streamTextContent: () => new ReadableStream({ start: (c) => c.close() }),
  getAnnotations: () => new Promise(() => {}),
}
const model = {
  proxy: { getPage: async () => page } as unknown as PDFDocumentProxy,
  pages: Array.from({ length: PAGES }, () => ({
    width: 600,
    height: 800,
    rotate: 0,
    origin: [0, 0],
    userUnit: 1,
  })),
  failedPages: new Set<number>(),
} as unknown as PdfOpenedDocument

function show(arrangement?: PdfArrangement, initialView = INITIAL_PDF_VIEW_STATE) {
  if (!root) {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  }
  act(() =>
    root!.render(
      <PdfViewer
        ref={viewer}
        model={model}
        arrangement={arrangement}
        initialView={initialView}
        onViewChange={(v) => void (view = v)}
        onCurrentPageChange={(p) => void (current = p)}
        onGoToDest={() => {}}
        labels={{
          page: (n) => `p${n}`,
          brokenPage: 'broken',
          internalLink: 'link',
          scrollbar: 'scroll',
          scrollPosition: (n, count) => `${n}/${count}`,
        }}
      />,
    ),
  )
}

const close = () => {
  act(() => root?.unmount())
  root = null
  host?.remove()
}

const scrollTo = (left: number) =>
  act(() => {
    scroller().scrollLeft = left
    scroller().dispatchEvent(new Event('scroll'))
  })

function touch(type: string, points: readonly (readonly [number, number])[]) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const touches = points.map(([clientX, clientY]) => ({ clientX, clientY, target: scroller() }))
  Object.defineProperty(event, 'touches', { value: touches })
  Object.defineProperty(event, 'changedTouches', { value: [] })
  act(() => void scroller().dispatchEvent(event))
}

const across: PdfArrangement = { spread: 'one', flow: 'across' }
const pairs: PdfArrangement = { spread: 'two', flow: 'down' }

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  viewWidth = 800
  glides = []
  Element.prototype.scrollTo = ((to: { left: number }) =>
    void glides.push(to.left)) as unknown as typeof Element.prototype.scrollTo
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  const isScroller = (el: Element) => el.classList.contains('m-pdf-scroll')
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScroller(this) ? viewWidth : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScroller(this) ? VIEW_H : 0
  })
})
afterEach(() => {
  close()
  Reflect.deleteProperty(Element.prototype, 'scrollTo')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a screen for each page', () => {
  it('fits the whole page and draws the one on screen with its neighbours', () => {
    show(across)
    const box = pageBox(0)
    expect(box.height).toBeLessThanOrEqual(VIEW_H - 16)
    expect(box.left + box.width / 2).toBeCloseTo(400, -1)
    expect(drawn()).toEqual([0, 1])
    expect(q('.m-pdf-pages').style.width).toBe(`${PAGES * 800}px`)
    expect(scroller().dataset.stops).toBe('true')
    expect(host.querySelectorAll('.m-pdf-row-stop').length).toBeGreaterThan(1)
  })

  it('goes to a page sideways, and says which page is on screen', () => {
    show(across)
    act(() => viewer.current!.scrollToPage(5))
    expect(scroller().scrollLeft).toBe(4000)
    expect(current).toBe(5)
    scrollTo(4350)
    expect(current).toBe(5)
    scrollTo(4450)
    expect(current).toBe(6)
    // opened again later: the same page
    const kept = view
    close()
    show(across, kept)
    expect(scroller().scrollLeft).toBe(4800)
  })

  it('stays on its page when the window gets another width', () => {
    show(across)
    act(() => viewer.current!.scrollToPage(5))
    viewWidth = 500
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(scroller().scrollLeft).toBe(2500)
    expect(current).toBe(5)
  })

  it('is moved freely once zoomed in, with no stops', () => {
    show(across)
    act(() => viewer.current!.scrollToPage(2))
    touch('touchstart', [
      [300, 300],
      [500, 300],
    ])
    expect(scroller().dataset.stops).toBe('false')
    touch('touchmove', [
      [100, 300],
      [700, 300],
    ])
    touch('touchend', [])
    expect(viewer.current!.getScale()).toBeGreaterThan(1.5)
    expect(scroller().dataset.stops).toBe('false')
    const box = pageBox(2)
    const left = box.left - scroller().scrollLeft
    // the middle of the page, held by the fingers, is still in the middle of the view
    expect(left + box.width / 2).toBeCloseTo(400, -1)
    // fitting again shows the page's own screen
    act(() => viewer.current!.fitToWidth())
    expect(scroller().scrollLeft).toBe(1600)
    expect(scroller().dataset.stops).toBe('true')
  })

  it('turns the page for two fingers that push it, and goes back for a small push', () => {
    show(across)
    act(() => viewer.current!.scrollToPage(2))
    const push = (by: number) => {
      touch('touchstart', [
        [400, 300],
        [500, 300],
      ])
      touch('touchmove', [
        [400 + by, 300],
        [500 + by, 300],
      ])
      // the slop counts from the second move on
      touch('touchmove', [
        [400 + by, 300],
        [500 + by, 300],
      ])
      touch('touchend', [])
    }
    push(-200)
    expect(glides.at(-1)).toBe(2400)
    act(() => viewer.current!.scrollToPage(2))
    push(-60)
    expect(glides.at(-1)).toBe(1600)
    act(() => viewer.current!.scrollToPage(2))
    push(200)
    expect(glides.at(-1)).toBe(800)
  })

  it('does not stay between two pages when nothing holds it', () => {
    vi.useFakeTimers()
    show(across)
    scrollTo(500)
    act(() => void vi.advanceTimersByTime(300))
    expect(glides).toEqual([800])
  })
})

describe('two pages to a row', () => {
  it('fits both and draws whole rows around the view', () => {
    show(pairs)
    const [left, right] = [pageBox(0), pageBox(1)]
    expect(left.top).toBe(right.top)
    expect(right.left).toBeGreaterThan(left.left + left.width)
    expect(right.left + right.width).toBeLessThanOrEqual(800)
    expect(drawn()).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('shows a page on the right side by its row', () => {
    show(pairs)
    act(() => viewer.current!.scrollToPage(5))
    expect(scroller().scrollTop).toBe(pageBox(4).top - 8)
    expect(current).toBe(5)
  })
})

describe('another arrangement', () => {
  it('keeps the page on screen through all of them', () => {
    show()
    act(() => viewer.current!.scrollToPage(5))
    const all: PdfArrangement[] = [
      across,
      pairs,
      { spread: 'cover', flow: 'down' },
      { spread: 'cover', flow: 'across' },
      { spread: 'one', flow: 'down' },
    ]
    for (const next of all) {
      show(next)
      expect(current, JSON.stringify(next)).toBe(5)
      const box = pageBox(5)
      expect(box.left + box.width - scroller().scrollLeft).toBeGreaterThan(0)
      expect(box.top - scroller().scrollTop).toBeLessThan(VIEW_H)
    }
    expect(scroller().scrollTop).toBe(pageBox(5).top)
  })

  it('is not led astray by fitting a view that fits already', () => {
    show()
    act(() => viewer.current!.scrollToPage(2))
    act(() => viewer.current!.fitToWidth())
    act(() => viewer.current!.scrollToPage(6))
    show(pairs)
    expect(current).toBe(6)
  })
})
