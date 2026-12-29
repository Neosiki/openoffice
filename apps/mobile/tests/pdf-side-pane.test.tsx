// The reference pane of wide windows: another place of the document beside it, read only, with
// what is not saved yet, out of the way of the pen and of the AI.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PdfPageOverlayContext } from '../src/renderer/editors/pdf/view/PdfViewer'
import { SideMarks } from '../src/renderer/editors/pdf/view/side/SideMarks'
import type { PdfThumbPage } from '../src/renderer/editors/pdf/view/thumbs/pageMarks'
import {
  click,
  drawn,
  mount,
  open,
  pageWidth,
  pdf,
  penOn,
  pointer,
  q,
  resizeTo,
  rest,
  scrollTo,
  setUp,
  setUpOnce,
  stroke,
  tearDown,
  tearDownOnce,
  touch,
  until,
  wait,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const side = () => q('pdf-side')
const scrollers = () => [...document.querySelectorAll<HTMLElement>('.m-pdf-scroll')]
const main = () => document.querySelector<HTMLElement>('.m-pdf-scroll[data-main]')!
const reference = () => side()!.querySelector<HTMLElement>('.m-pdf-scroll')!
const topIn = (scroller: HTMLElement, page: number) =>
  parseFloat(scroller.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!.style.top)
const shown = () => q('pdf-side-page')!.textContent
const openSide = async () => {
  click(q('editor-more-btn'))
  click(q('editor-more-pdfSide'))
  await rest()
}

describe('the reference pane', () => {
  it('opens at the page that is read, goes its own way, and trades places', async () => {
    const { doc } = await open(await pdf(9))
    mount(doc)
    await rest()
    scrollTo(main(), topIn(main(), 2))
    await rest()
    await openSide()
    expect(side()!.getAttribute('aria-label')).toBe('참고 창')
    expect(shown()).toBe('3 / 9')
    expect(scrollers()).toHaveLength(2)

    scrollTo(reference(), topIn(reference(), 6))
    await rest()
    expect(shown()).toBe('7 / 9')
    expect(q('pdf-page-chip')!.textContent).toBe('3 / 9')

    click(q('pdf-side-swap'))
    await rest()
    expect(shown()).toBe('3 / 9')
    expect(q('pdf-page-chip')!.textContent).toBe('7 / 9')

    click(q('pdf-side-close'))
    await rest()
    expect(side()).toBeNull()
    expect(q('pdf-page-chip')!.textContent).toBe('7 / 9')
  }, 60_000)

  it('is read only: no tools of the edit mode in it', async () => {
    const { doc } = await open(await pdf(4))
    const screen = mount(doc)
    await openSide()
    screen.set({ mode: 'edit' })
    await rest()
    penOn(0)
    expect(main().querySelector('[data-testid="pdf-ink-write-layer-0"]')).not.toBeNull()
    expect(side()!.querySelector('[data-testid="pdf-ink-write-layer-0"]')).toBeNull()
  }, 60_000)

  it('shows what is not saved, once the pen has rested', async () => {
    const { doc, edit } = await open(await pdf(4))
    const screen = mount(doc)
    await openSide()
    screen.set({ mode: 'edit' })
    await rest()
    const layer = penOn(0)
    expect(side()!.querySelector('[data-testid^="pdf-side-marks"]')).toBeNull()
    stroke(layer, [
      [20, 30],
      [60, 34],
    ])
    // the next stroke has begun
    pointer(layer, 'pointerdown', {
      pointerType: 'pen',
      pointerId: 9,
      clientX: 20,
      clientY: 80,
      buttons: 1,
    })
    await wait(700)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    expect(side()!.querySelector('[data-testid^="pdf-side-marks"]')).toBeNull()
    pointer(layer, 'pointerup', { pointerType: 'pen', pointerId: 9, clientX: 20, clientY: 80 })
    await until(() => q('pdf-side-marks-0') !== null, 'the stroke in the pane')
    expect(side()!.contains(q('pdf-side-marks-0'))).toBe(true)
    // a page without any is not drawn twice
    expect(q('pdf-side-marks-1')).toBeNull()

    // on dark paper photos lie over the page in their own colors: the copy leaves them free
    const canvas = q('pdf-side-marks-0') as HTMLCanvasElement
    const modes: string[] = []
    const ctx = canvas.getContext('2d')!
    const draw = ctx.drawImage.bind(ctx)
    ctx.drawImage = ((...args: Parameters<typeof draw>) => {
      modes.push(`${(args[0] as HTMLElement).className} ${ctx.globalCompositeOperation}`)
      return draw(...args)
    }) as typeof ctx.drawImage
    const picture = canvas.closest('.m-pdf-page')!.querySelector('.m-pdf-page-content canvas')!
    const photos = Object.assign(document.createElement('canvas'), {
      className: 'm-pdf-photos',
      width: 10,
      height: 10,
    })
    picture.after(photos)
    await rest()
    expect(modes).toHaveLength(2)
    expect(modes[1]).toBe('m-pdf-photos destination-out')
  }, 60_000)

  it('keeps saved tape covered, whatever is lifted in the document', async () => {
    const first = await open(await pdf(2))
    const laying = mount(first.doc, { mode: 'edit' })
    await rest()
    click(q('pdf-tool-tape'))
    await rest()
    const k = pageWidth(0) / 400
    stroke(q('pdf-tape-surface-0')!, [
      [50 * k, 200 * k],
      [100 * k, 230 * k],
      [150 * k, 260 * k],
    ])
    expect(await first.edit.services.saveNow()).toBe(true)
    laying.unmount()

    const { doc } = await open(first.saved.at(-1)!)
    mount(doc)
    await until(() => q('pdf-tape') !== null, 'the strip in the document')
    await openSide()
    await until(() => q('pdf-side-marks-0') !== null, 'the strip in the pane')
    click(q('pdf-tape'))
    await rest()
    expect(q('pdf-tape')!.dataset.lifted).toBe('true')
    expect(side()!.querySelector('[data-testid="pdf-side-marks-0"]')).not.toBeNull()
    expect(side()!.querySelector('[data-testid="pdf-tape"]')).toBeNull()
  }, 60_000)

  it('takes a finger on each of the two for no pinch', async () => {
    const { doc } = await open(await pdf(4))
    mount(doc)
    await openSide()
    const here = main().querySelector('.m-pdf-page')!
    const there = reference().querySelector('.m-pdf-page')!
    const at = (y: number) => ({ on: here, x: 80, y })
    const width = () => parseFloat(main().querySelector<HTMLElement>('.m-pdf-page')!.style.width)
    const before = width()
    const move = async (other: Element) => {
      const still = { on: other, x: 300, y: 300 }
      touch(here, 'touchstart', [still, at(300)])
      for (const y of [260, 200, 100]) touch(here, 'touchmove', [still, at(y)])
      touch(here, 'touchend', [still], at(100))
      touch(here, 'touchend', [], still)
      await rest()
    }
    // the hand that holds the other place still lets this one be moved, at the same size
    await move(there)
    expect(width()).toBe(before)
    expect(main().scrollTop).toBeGreaterThan(100)
    // two on the same one zoom it
    await move(here)
    expect(width()).toBeGreaterThan(before * 1.1)
  }, 60_000)

  it('makes room for the AI and comes back to its page after it', async () => {
    const { doc } = await open(await pdf(9))
    const screen = mount(doc)
    await openSide()
    scrollTo(reference(), topIn(reference(), 4))
    await rest()
    screen.set({ ai: true })
    await rest()
    expect(side()).toBeNull()
    screen.set({ ai: false })
    await rest()
    expect(shown()).toBe('5 / 9')
  }, 60_000)

  it('is closed by Back before edit mode and the document, while it shows', async () => {
    const { doc } = await open(await pdf(3))
    const screen = mount(doc)
    await openSide()
    screen.set({ mode: 'edit' })
    await rest()
    act(() => window.history.back())
    await rest()
    expect(side()).toBeNull()
    expect(screen.state.mode).toBe('edit')

    // out of sight it is no step: Back ends edit mode
    await openSide()
    screen.set({ ai: true })
    await rest()
    act(() => window.history.back())
    await rest()
    expect(screen.state.mode).toBe('view')
    screen.set({ ai: false })
    await rest()
    expect(side()).not.toBeNull()
  }, 60_000)

  it('goes while the window is too narrow for two and comes back to its page', async () => {
    const { doc } = await open(await pdf(9))
    mount(doc)
    await openSide()
    scrollTo(reference(), topIn(reference(), 4))
    await rest()
    expect(shown()).toBe('5 / 9')
    await resizeTo(700)
    expect(side()).toBeNull()
    act(() => q('editor-more-btn')!.click())
    expect(q('editor-more-pdfSide')).toBeNull()
    act(() => window.history.back())
    await rest()
    await resizeTo(1000)
    expect(shown()).toBe('5 / 9')
  }, 60_000)

  it('gives pictures a canvas of their own on dark paper, which turns the other one', async () => {
    const page: PdfPageOverlayContext = {
      pageIndex: 0,
      rendered: true,
      geom: { x0: 0, y0: 0, width: 100, height: 100, rotation: 0 },
      scale: 1,
      width: 100,
      height: 100,
    } as never
    const host = document.body.appendChild(document.createElement('div'))
    host.className = 'm-pdf-page'
    const root = createRoot(host)
    const asked: (string | undefined)[] = []
    const marks = {
      on: () => [{}],
      paintAdded: () => false,
      paint: (ctx: CanvasRenderingContext2D, { pictures }: PdfThumbPage) => {
        asked.push(pictures?.().canvas.dataset.testid)
        expect(ctx.canvas.classList).toContain('m-pdf-doc-colors')
        if (pictures) expect(pictures().canvas.classList).not.toContain('m-pdf-doc-colors')
      },
    }
    for (const darkPaper of [false, true])
      act(() => root.render(<SideMarks page={page} marks={marks} darkPaper={darkPaper} />))
    expect(asked).toEqual([undefined, 'pdf-side-pictures-0'])
    act(() => root.unmount())
    host.remove()
  })

  it('leaves a document that never opened it as it was', async () => {
    const { doc } = await open(await pdf(3))
    mount(doc)
    await rest()
    const before = drawn.renders.length
    await rest()
    expect(drawn.renders.length).toBe(before)
    expect(scrollers()).toHaveLength(1)
  }, 60_000)
})
