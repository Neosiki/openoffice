// The way from the editing side to the pages (`ctx.viewer`): one handle for as long as the screen
// is there. What a feature makes keeps the handle and is given to the viewer again, so a handle of
// each render would keep all the renders before it (every stroke of a long page left one behind).
import { act, useSyncExternalStore } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import type { PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import {
  startPdfDocument,
  type PdfViewerHandle,
  type PdfWorkspaceContext,
} from '../src/renderer/editors/pdf/view'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import {
  mount,
  open,
  pageTop,
  pdf,
  q,
  relayout,
  rest,
  scrollEl,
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

/** The viewer with a feature that only writes down what it is given, and can ask for a render. */
async function withFeature(pages: number) {
  const { edit } = await open(await pdf(pages))
  const seen: PdfWorkspaceContext['viewer'][] = []
  const listeners = new Set<() => void>()
  let edits = 0
  const doc = startPdfDocument({ client: {} } as EditorHost, edit.getModel(), {
    useExtension: (ctx) => {
      useSyncExternalStore(
        (tell) => {
          listeners.add(tell)
          return () => listeners.delete(tell)
        },
        () => edits,
      )
      seen.push(ctx.viewer)
      const { viewer } = ctx
      // as the features do: a function of this render, which the viewer draws its pages with
      return { renderPageOverlay: () => (viewer ? null : null) }
    },
  })
  const screen = mount(doc as PdfEditDocument)
  await rest()
  const change = async () => {
    act(() => {
      edits += 1
      listeners.forEach((tell) => tell())
    })
    relayout()
    await rest()
  }
  return { screen, seen, change }
}

describe('the handle a feature is given', () => {
  it('is the same one at every change, and leads to the pages', async () => {
    const { seen, change } = await withFeature(9)
    for (let i = 0; i < 5; i++) await change()
    expect(seen.length).toBeGreaterThan(5)
    expect(new Set(seen).size).toBe(1)
    const viewer = seen[0] as PdfViewerHandle
    act(() => viewer.scrollToPage(6))
    await rest()
    expect(scrollEl().scrollTop).toBeCloseTo(pageTop(6) - 8, 0)
    expect(viewer.getCurrentPage()).toBe(6)
    expect(viewer.getRenderWindow()!.first).toBeLessThanOrEqual(6)
    expect(viewer.getRenderWindow()!.last).toBeGreaterThanOrEqual(6)
    act(() => viewer.scrollToPage(1))
    await rest()
    expect(viewer.getCurrentPage()).toBe(1)
  }, 60_000)

  it('stays the same through the edit mode, a turned screen and the text without the pages', async () => {
    setWidth(390)
    const { screen, seen, change } = await withFeature(9)
    screen.set({ mode: 'edit' })
    await rest()
    setWidth(1000)
    act(() => void window.dispatchEvent(new Event('resize')))
    relayout()
    await rest()
    const viewer = seen[0] as PdfViewerHandle
    act(() => viewer.scrollToPage(4))
    await rest()
    expect(viewer.getCurrentPage()).toBe(4)
    screen.set({ mode: 'view' })
    act(() => setPdfLook({ view: 'text' }))
    await rest()
    expect(q('pdf-text-view')).not.toBeNull()
    await change()
    // no pages on the screen: the page read last, and nothing that throws
    expect(viewer.getCurrentPage()).toBe(4)
    expect(viewer.getRenderWindow()).toBeNull()
    act(() => setPdfLook({ view: 'pages' }))
    await rest()
    act(() => viewer.scrollToPage(7))
    await rest()
    expect(viewer.getCurrentPage()).toBe(7)
    expect(new Set(seen).size).toBe(1)
  }, 60_000)
})
