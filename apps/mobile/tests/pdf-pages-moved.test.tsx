// The page that is looked at stays in view through a save that gives the pages new places: some
// deleted, moved or added (view/pagesMoved.ts).
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PdfEditSession } from '../src/renderer/editors/pdf/edit'
import { runPdfImport } from '../src/renderer/editors/pdf/features/pages/pageOps'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import { pagesMoved } from '../src/renderer/editors/pdf/view/pagesMoved'
import {
  click,
  mount,
  open,
  pdf,
  q,
  rest,
  scrollTo,
  setUp,
  setUpOnce,
  tearDown,
  tearDownOnce,
  touch,
} from './helpers/pdfPagePanel'

const at = { fitWidth: true, scale: 1, anchorPage: 0, anchorFraction: 0 }

describe('the places of the pages after a save', () => {
  const shown = [0, 1, 2, 3, 4, 5]

  it('says nothing when every page keeps its place', () => {
    expect(pagesMoved(shown, [...shown])).toBeNull()
  })

  it('follows a page that moved, and goes to the next one when it is gone', () => {
    const moved = pagesMoved(shown, [0, 4, 2, 3])!
    expect([0, 1, 2, 3, 4, 5].map((page) => moved.page(page))).toEqual([0, 2, 2, 3, 1, 1])
    const zoomed = { ...at, fitWidth: false, scale: 2.5 }
    expect(moved.view({ ...zoomed, anchorPage: 4, anchorFraction: 0.4 })).toEqual({
      ...zoomed,
      anchorPage: 1,
      anchorFraction: 0.4,
      wentTo: 1,
    })
    // its own place is gone with it
    expect(moved.view({ ...at, anchorPage: 1, anchorFraction: 0.4 })).toMatchObject({
      anchorPage: 2,
      anchorFraction: 0,
    })
  })

  it('goes by the page that is read, not by the end of the one before it at the top', () => {
    const moved = pagesMoved(shown, [2, 0, 1, 3, 4, 5])!
    const old = { ...at, anchorPage: 2, anchorFraction: 0.9, current: { page: 3, fraction: -0.1 } }
    const view = moved.view(old)
    expect(view).toMatchObject({ anchorPage: 3, anchorFraction: -0.1, wentTo: 3 })
    // a render that is done twice asks twice
    expect(moved.view(view)).toBe(view)
  })

  it('counts pages from elsewhere, which nobody looked at', () => {
    const moved = pagesMoved([0, 1, 2], [-1, -1, 0, 1, 2])!
    expect([0, 1, 2].map((page) => moved.page(page))).toEqual([2, 3, 4])
    // a place past the last page is no page from elsewhere
    expect(moved.view({ ...at, anchorPage: 9 })).toMatchObject({ anchorPage: 4 })
  })

  it('counts the pages that were added where the viewer had them', () => {
    // 6 was put after the first page
    const moved = pagesMoved([0, 6, 1, 2, 3, 4, 5], [0, 6, 1, 2, 3, 4, 5])
    expect(moved).toBeNull()
    const both = pagesMoved([0, 6, 1, 2, 3, 4, 5], [6, 2, 3, 4, 5])!
    expect(both.page(6)).toBe(0)
    expect(both.page(3)).toBe(2)
    expect(both.view({ ...at, anchorPage: 4 })).toMatchObject({ anchorPage: 2 })
  })
})

describe('a save on the screen', () => {
  beforeAll(setUpOnce)
  afterAll(tearDownOnce)
  beforeEach(setUp)
  afterEach(async () => {
    act(() => setPdfLook({ view: 'pages', spread: 'one', flow: 'down' }))
    await tearDown()
  })

  const main = () => document.querySelector<HTMLElement>('.m-pdf-scroll[data-main]')!
  const reference = () => q('pdf-side')!.querySelector<HTMLElement>('.m-pdf-scroll')!
  const page = (scroller: HTMLElement, i: number) =>
    scroller.querySelector<HTMLElement>(`.m-pdf-page[data-page="${i}"]`)!
  const top = (scroller: HTMLElement, i: number) => parseFloat(page(scroller, i).style.top)
  /** Where the page's top is from the top of the viewport. */
  const seen = (scroller: HTMLElement, i: number) => top(scroller, i) - scroller.scrollTop
  const chip = () => q('pdf-page-chip')!.textContent
  const save = async (edit: PdfEditSession) => {
    await act(async () => void (await edit.services.saveNow()))
    await rest()
  }
  /** Page 3 goes, and page 7 comes before page 2: 1 7 2 4 5 6 8 9. */
  const change = (edit: PdfEditSession) =>
    act(() => {
      const { failures } = edit.services.dispatch([
        { op: 'deletePage', pageIndex: 2 },
        { op: 'setPageOrder', order: [0, 6, 1, 3, 4, 5, 7, 8, 2] },
      ])
      expect(failures).toEqual([])
    })

  it('keeps both panes at their pages, and where they were on them', async () => {
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    click(q('editor-more-btn'))
    click(q('editor-more-pdfSide'))
    await rest()
    // the end of page 6 still shows over page 7
    scrollTo(main(), top(main(), 6) - 60)
    scrollTo(reference(), top(reference(), 1) + 40)
    await rest()
    expect([chip(), q('pdf-side-page')!.textContent]).toEqual(['7 / 9', '2 / 9'])
    const before = [seen(main(), 6), seen(reference(), 1)]
    change(edit)
    await save(edit)
    expect([chip(), q('pdf-side-page')!.textContent]).toEqual(['2 / 8', '3 / 8'])
    expect(seen(main(), 1)).toBeCloseTo(before[0]!, 0)
    expect(seen(reference(), 2)).toBeCloseTo(before[1]!, 0)
  }, 60_000)

  it('brings the pane back at its page when it was out of the way for the AI', async () => {
    const { doc, edit } = await open(await pdf(9))
    const screen = mount(doc)
    await rest()
    click(q('editor-more-btn'))
    click(q('editor-more-pdfSide'))
    await rest()
    scrollTo(reference(), top(reference(), 1) + 40)
    await rest()
    expect(q('pdf-side-page')!.textContent).toBe('2 / 9')
    const before = seen(reference(), 1)
    screen.set({ ai: true })
    await rest()
    expect(q('pdf-side')).toBeNull()
    change(edit)
    await save(edit)
    screen.set({ ai: false })
    await rest()
    expect(q('pdf-side-page')!.textContent).toBe('3 / 8')
    expect(seen(reference(), 2)).toBeCloseTo(before, 0)
  }, 60_000)

  it('keeps the zoom and the place across the page', async () => {
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    const finger = (x: number) => ({ on: main(), x, y: 300 })
    touch(main(), 'touchstart', [finger(160), finger(240)])
    touch(main(), 'touchmove', [finger(120), finger(280)])
    touch(main(), 'touchend', [])
    await rest()
    const wide = parseFloat(page(main(), 0).style.width)
    expect(wide).toBeGreaterThan(window.innerWidth)
    scrollTo(main(), top(main(), 6) + 50)
    act(() => {
      main().scrollLeft = 123
      main().dispatchEvent(new Event('scroll'))
    })
    await rest()
    change(edit)
    await save(edit)
    expect(chip()).toBe('2 / 8')
    expect(parseFloat(page(main(), 1).style.width)).toBeCloseTo(wide, 1)
    expect(seen(main(), 1)).toBeCloseTo(-50, 0)
    expect(main().scrollLeft).toBeCloseTo(123, 0)
  }, 60_000)

  it('goes to the page after the one that was deleted', async () => {
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    scrollTo(main(), top(main(), 2) + 30)
    await rest()
    expect(chip()).toBe('3 / 9')
    change(edit)
    await save(edit)
    // page 4, from its top
    expect(chip()).toBe('4 / 8')
    expect(seen(main(), 3)).toBeCloseTo(0, 0)
  }, 60_000)

  it('does so with a screen for each page, and with two side by side', async () => {
    act(() => setPdfLook({ flow: 'across' }))
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    act(() => {
      main().scrollLeft = parseFloat(page(main(), 6).style.left)
      main().dispatchEvent(new Event('scroll'))
    })
    await rest()
    expect(chip()).toBe('7 / 9')
    change(edit)
    await save(edit)
    expect(chip()).toBe('2 / 8')
    act(() => setPdfLook({ flow: 'down', spread: 'two' }))
    await rest()
    expect(chip()).toBe('1–2 / 8')
    // 1 2 | 7 4 | 5 6 | 8 9 after page 7 went back
    act(
      () => void edit.services.dispatch([{ op: 'setPageOrder', order: [0, 2, 1, 3, 4, 5, 6, 7] }]),
    )
    scrollTo(main(), top(main(), 2))
    await rest()
    expect(chip()).toBe('3–4 / 8')
    await save(edit)
    expect(chip()).toBe('1–2 / 8')
  }, 60_000)

  it('goes on in the text of the same page, and shows that page when the pages come back', async () => {
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    scrollTo(main(), top(main(), 6))
    await rest()
    act(() => setPdfLook({ view: 'text' }))
    await rest()
    expect(chip()).toBe('7 / 9')
    change(edit)
    await save(edit)
    expect(chip()).toBe('2 / 8')
    act(() => setPdfLook({ view: 'pages' }))
    await rest()
    expect(chip()).toBe('2 / 8')
  }, 60_000)

  it('stays on its page when the pages of another document are put in before it', async () => {
    const { doc, edit, saved } = await open(await pdf(6))
    mount(doc)
    await rest()
    scrollTo(main(), top(main(), 3) + 20)
    await rest()
    expect(chip()).toBe('4 / 6')
    const before = seen(main(), 3)
    // an edit that waits is saved first, which gives the pages new places too
    act(() => void edit.services.dispatch([{ op: 'deletePage', pageIndex: 0 }]))
    await act(async () => {
      const { outcome } = await runPdfImport({
        services: edit.services,
        write: async (bytes) => saved.push(bytes) > 0,
        other: await pdf(2),
        place: { kind: 'after', page: 1 },
      })
      expect(outcome).toBe('done')
    })
    await rest()
    // 2, the two others, 3, 4, 5, 6
    expect(chip()).toBe('5 / 7')
    expect(seen(main(), 4)).toBeCloseTo(before, 0)
  }, 60_000)

  it('stays on its page when a note page was put in before it', async () => {
    const { doc, edit } = await open(await pdf(5))
    mount(doc, { mode: 'edit' })
    await rest()
    act(() => {
      const { failures } = edit.services.dispatch([
        { op: 'insertBlankPage', after: 0, pageIndex: 5, width: 400, height: 500 },
        { op: 'deletePage', pageIndex: 1 },
      ])
      expect(failures).toEqual([])
    })
    await rest()
    // shown: 1, the note page, 2 (to be deleted), 3, 4, 5
    scrollTo(main(), top(main(), 3) + 20)
    await rest()
    const before = seen(main(), 3)
    await save(edit)
    // the file: 1, the note page, 3, 4, 5
    expect(seen(main(), 3)).toBeCloseTo(before, 0)
  }, 60_000)
})
