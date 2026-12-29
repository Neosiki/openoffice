// [⋯] → View options: what a choice does to the pages, the page chip and the editing.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PDF_LOOK_KEY } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import {
  click,
  mount,
  open,
  pageTop,
  pageWidth,
  pdf,
  penOn,
  q,
  rest,
  setUp,
  setUpOnce,
  setWidth,
  stroke,
  tearDown,
  tearDownOnce,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const chip = () => q('pdf-page-chip')!
const kept = () => JSON.parse(window.localStorage.getItem(PDF_LOOK_KEY) ?? 'null')
const left = (page: number) =>
  parseFloat(document.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!.style.left)
const openSheet = async () => {
  click(q('editor-more-btn'))
  click(q('editor-more-pdfLook'))
  await rest()
}
const choose = async (...choices: string[]) => {
  for (const choice of choices) click(q(`pdf-look-${choice}`))
  await rest()
}
const goTo = async (page: number) => {
  click(chip())
  await rest()
  const field = q('pdf-goto-input') as HTMLInputElement
  // ready to be typed over
  expect(document.activeElement).toBe(field)
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length])
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      String(page),
    )
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  click(q('pdf-goto-submit'))
  await rest()
}

describe('fit to width in the header of a wide window', () => {
  it('is there only while the page does not fit', async () => {
    setWidth(1000)
    const { doc } = await open(await pdf(3))
    mount(doc)
    await rest()
    expect(q('view-tool-bookmark')).not.toBeNull()
    expect(q('view-tool-fitWidth')).toBeNull()
  }, 60_000)
})

describe('the view options', () => {
  it('show the choice of this device and act at once, with the sheet left open', async () => {
    const { doc } = await open(await pdf(6))
    mount(doc)
    await rest()
    expect(chip().textContent).toBe('1 / 6')
    const wide = pageWidth(0)
    await openSheet()
    const chosen = () =>
      [...q('pdf-look-sheet')!.querySelectorAll('[aria-checked="true"]')].map((b) => b.textContent)
    expect(chosen()).toEqual(['쪽 그대로', '한 쪽', '위아래로 이어서', '가흰색'])
    expect(kept()).toBeNull()

    await choose('spread-two')
    expect(chosen()).toEqual(['쪽 그대로', '두 쪽', '위아래로 이어서', '가흰색'])
    expect(kept()).toMatchObject({ view: 'pages', spread: 'two', flow: 'down' })
    expect(q('pdf-look-sheet')).not.toBeNull()
    expect(pageTop(1)).toBe(pageTop(0))
    expect(left(1)).toBeGreaterThan(left(0) + pageWidth(0))
    expect(pageWidth(0)).toBeLessThan(wide / 2)

    await choose('flow-across')
    expect(q('pdf-scroll')!.dataset.flow).toBe('across')
    act(() => window.history.back())
    await rest()
    expect(q('pdf-look-sheet')).toBeNull()
  }, 60_000)

  it('make the page chip name both pages, and the lone ones alone', async () => {
    const { doc } = await open(await pdf(6))
    mount(doc)
    await openSheet()
    await choose('spread-two')
    expect(chip().textContent).toBe('1–2 / 6')
    expect(chip().getAttribute('aria-label')).toBe('6쪽 중 1–2쪽')
    act(() => window.history.back())
    await rest()
    await goTo(4)
    expect(chip().textContent).toBe('3–4 / 6')

    await openSheet()
    await choose('spread-cover')
    act(() => window.history.back())
    await rest()
    // the page that was looked at stays: 4 is on the left of 4–5 only without a cover
    expect(chip().textContent).toBe('4–5 / 6')
    await goTo(1)
    expect(chip().textContent).toBe('1 / 6')
    expect(chip().getAttribute('aria-label')).toBe('6쪽 중 1쪽')
    await goTo(6)
    expect(chip().textContent).toBe('6 / 6')
  }, 60_000)

  it('leave out the pages for the text alone, and bring them back to edit', async () => {
    setWidth(390)
    const { doc } = await open(await pdf(6))
    const screen = mount(doc)
    await openSheet()
    await choose('spread-two', 'view-text')
    expect(q('pdf-look-spread-two')).toBeNull()
    expect(q('pdf-look-flow-down')).toBeNull()
    expect(chip().textContent).toBe('1 / 6')
    act(() => window.history.back())
    await rest()
    click(q('editor-mode-toggle'))
    await rest()
    expect(screen.state.mode).toBe('edit')
    expect(q('pdf-text-view')).toBeNull()
    expect(pageTop(1)).toBe(pageTop(0))
    screen.set({ mode: 'view' })
    await rest()
    expect(q('pdf-text-view')).not.toBeNull()
    expect(kept()).toMatchObject({ view: 'text', spread: 'two' })
  }, 60_000)

  it('leave writing on the right page of two on that page', async () => {
    const { doc, edit } = await open(await pdf(4))
    const screen = mount(doc)
    await openSheet()
    await choose('spread-two')
    act(() => window.history.back())
    await rest()
    screen.set({ mode: 'edit' })
    await rest()
    stroke(penOn(1), [
      [20, 30],
      [60, 34],
      [90, 40],
    ])
    await rest()
    const { drawings } = edit.store.getSnapshot()
    expect(drawings.map((d) => d.input.pageIndex)).toEqual([1])
  }, 60_000)
})
