// The places other features plug into: the groups of [⋯], round buttons on the floating row, the
// one bar under the pages, and the text that stands in for the pages.
import { useSyncExternalStore } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import type { PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { startPdfDocument, type PdfWorkspaceChrome } from '../src/renderer/editors/pdf/view'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import {
  click,
  currentCell,
  mount,
  open,
  openPanel,
  pageTop,
  pdf,
  q,
  relayout,
  rest,
  scrollEl,
  scrollTo,
  setUp,
  setUpOnce,
  setWidth,
  tearDown,
  tearDownOnce,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const group = (id: string) =>
  [...(q(`more-section-${id}`)?.querySelectorAll<HTMLElement>('button') ?? [])].map((b) =>
    b.dataset.testid!.replace('editor-more-', ''),
  )
const title = (id: string) => q(`more-section-${id}`)?.querySelector('h3')?.textContent
const openMore = () => click(q('editor-more-btn'))

/** The viewer with a feature whose part of the screen a test changes. */
async function withFeature(pages: number, first: PdfWorkspaceChrome = {}) {
  const { edit } = await open(await pdf(pages))
  let part = first
  const listeners = new Set<() => void>()
  const doc = startPdfDocument({ client: {} } as EditorHost, edit.getModel(), {
    useExtension: () =>
      useSyncExternalStore(
        (tell) => {
          listeners.add(tell)
          return () => listeners.delete(tell)
        },
        () => part,
      ),
  })
  const screen = mount(doc as PdfEditDocument)
  await rest()
  const give = async (next: PdfWorkspaceChrome) => {
    act(() => {
      part = next
      listeners.forEach((tell) => tell())
    })
    relayout()
    await rest()
  }
  return { screen, give }
}

const bar = <div data-testid="test-bar">bar</div>

describe('the groups of [⋯]', () => {
  it('are Go to, Reading and Document, then the file', async () => {
    setWidth(390)
    await withFeature(3, {
      moreItems: [
        { id: 'aloud', label: 'aloud', section: 'read', onPress: () => {} },
        { id: 'convert', label: 'convert', onPress: () => {} },
      ],
    })
    openMore()
    expect(group('find')).toEqual(['pdfSearch', 'pdfOutline', 'pdfPageThumbs'])
    expect(group('read')).toEqual(['pdfLook', 'aloud'])
    expect(group('document')).toEqual(['convert'])
    expect(['find', 'read', 'document', 'file'].map(title)).toEqual([
      '찾아가기',
      '읽기',
      '문서',
      '파일',
    ])
    expect(q('editor-more-pdfOutline')!.textContent).toBe('목차와 책갈피')
    click(q('editor-more-pdfOutline'))
    await rest()
    expect(q('pdf-outline-sheet')).not.toBeNull()
  }, 60_000)

  it('have [Go to page] only where no page chip shows: a phone while editing', async () => {
    const { doc } = await open(await pdf(3))
    const screen = mount(doc)
    const rows = async (width: number, mode: 'view' | 'edit') => {
      setWidth(width)
      act(() => void window.dispatchEvent(new Event('resize')))
      screen.set({ mode })
      await rest()
      openMore()
      const shown = q('editor-more-pdfGoToPage') !== null
      expect(q('pdf-page-chip') !== null, `${width} ${mode}`).toBe(!shown)
      act(() => window.history.back())
      await rest()
      return shown
    }
    expect(await rows(1000, 'view')).toBe(false)
    expect(await rows(1000, 'edit')).toBe(false)
    expect(await rows(390, 'view')).toBe(false)
    expect(await rows(390, 'edit')).toBe(true)
  }, 60_000)
})

describe('round buttons while viewing', () => {
  const eye = { id: 'eye', label: '눈', icon: <svg />, pressed: true, onPress: () => {} }

  it('stand before the AI on a phone and in the app bar of a tablet', async () => {
    setWidth(390)
    const { screen } = await withFeature(3, { viewTools: [eye] })
    const button = q('view-tool-eye')!
    expect(button.closest('.ds-floating-tools')).not.toBeNull()
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(button.textContent).toBe('눈')
    expect(button.nextElementSibling).toBe(q('phone-view-ai-btn'))
    screen.set({ mode: 'edit' })
    expect(q('view-tool-eye')).toBeNull()
    screen.set({ mode: 'view' })
    setWidth(1000)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(q('view-tool-eye')!.closest('header')).not.toBeNull()
    expect(q('view-tool-eye')!.getAttribute('aria-pressed')).toBe('true')
  }, 60_000)
})

describe('the bar under the pages', () => {
  it('takes the place of the floating row and the page chip, while viewing', async () => {
    setWidth(390)
    const { screen, give } = await withFeature(3)
    expect(q('phone-view-ai-btn')).not.toBeNull()
    await give({ bottomBar: bar })
    expect(q('test-bar')).not.toBeNull()
    expect(q('phone-view-ai-btn')).toBeNull()
    expect(q('pdf-page-chip')).toBeNull()
    openMore()
    expect(q('editor-more-pdfGoToPage')).not.toBeNull()
    act(() => window.history.back())
    await rest()
    screen.set({ mode: 'edit' })
    expect(q('test-bar')).toBeNull()
    screen.set({ mode: 'view' })
    await give({})
    expect(q('phone-view-ai-btn')).not.toBeNull()
    expect(q('pdf-page-chip')).not.toBeNull()
  }, 60_000)

  it('leaves the page where it was, and the current page the same', async () => {
    const { give } = await withFeature(9)
    await openPanel()
    // the page turns a little above a third of the view: less height would turn it back
    const top = pageTop(4) - 700 / 3 + 5
    scrollTo(scrollEl(), top)
    await rest()
    expect(currentCell()).toEqual([4])
    await give({ bottomBar: bar })
    expect(scrollEl().scrollTop).toBe(top)
    expect(currentCell()).toEqual([4])
    await give({})
    expect(scrollEl().scrollTop).toBe(top)
    expect(currentCell()).toEqual([4])
  }, 60_000)
})

describe('the text in place of the pages', () => {
  it('shows while viewing only, and every way to a page leads to it', async () => {
    setWidth(390)
    const { doc } = await open(await pdf(9))
    const screen = mount(doc)
    await rest()
    act(() => setPdfLook({ view: 'text' }))
    await rest()
    expect(q('pdf-text-view')).not.toBeNull()
    expect(q('pdf-scroll')).toBeNull()

    openMore()
    click(q('editor-more-pdfPageThumbs'))
    await rest(120)
    click(document.querySelector<HTMLElement>('.ds-thumb-cell[data-index="2"]'))
    await rest(120)
    expect(q('pdf-page-chip')!.textContent).toBe('3 / 9')

    // editing is on the pages, at the page that was read
    screen.set({ mode: 'edit' })
    await rest()
    expect(q('pdf-text-view')).toBeNull()
    expect(scrollEl().scrollTop).toBe(pageTop(2))
    screen.set({ mode: 'view' })
    await rest()
    expect(q('pdf-text-view')).not.toBeNull()
    expect(q('pdf-page-chip')!.textContent).toBe('3 / 9')
  }, 60_000)

  it('does not move the pages when nothing was read further', async () => {
    const { doc } = await open(await pdf(9))
    mount(doc)
    await rest()
    scrollTo(scrollEl(), pageTop(3) + 200)
    await rest()
    act(() => setPdfLook({ view: 'text' }))
    await rest()
    act(() => setPdfLook({ view: 'pages' }))
    await rest()
    expect(scrollEl().scrollTop).toBeCloseTo(pageTop(3) + 200, 0)
  }, 60_000)
})
