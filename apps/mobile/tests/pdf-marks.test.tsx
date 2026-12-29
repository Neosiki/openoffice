// Bookmarks and the table of contents on the screen: the ribbon, the lists, editing the contents,
// the panel of wide windows, and leaving a document whose only change is a bookmark.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFName, PDFNumber, PDFString, type PDFDocument, type PDFRef } from 'pdf-lib'
import type { PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { packed } from './helpers/packedPdf'
import {
  click,
  mount,
  open,
  pageTop,
  panel,
  pdf,
  penOn,
  q,
  relayout,
  rest,
  scrollEl,
  scrollTo,
  setUp,
  setUpOnce,
  setWidth,
  stroke,
  tearDown,
  tearDownOnce,
  toggle,
  until,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(() => {
  setUp()
  setWidth(390)
})
afterEach(tearDown)

interface Entry {
  readonly title: string
  readonly page?: number
  /** How high on the page, instead of its start. */
  readonly top?: number
  readonly url?: string
  readonly children?: readonly Entry[]
}

/** An outline as another app writes it: every entry leads to the start of its page. */
const outline = (entries: readonly Entry[]) => (doc: PDFDocument) => {
  const { context, catalog } = doc
  const name = (key: string) => PDFName.of(key)
  const write = (list: readonly Entry[], parent: PDFRef) => {
    const refs = list.map(() => context.nextRef())
    list.forEach((entry, i) => {
      const dict = context.obj({ Parent: parent })
      dict.set(name('Title'), PDFString.of(entry.title))
      if (entry.page !== undefined)
        dict.set(
          name('Dest'),
          context.obj([
            doc.getPage(entry.page).ref,
            ...(entry.top === undefined ? ['Fit'] : ['XYZ', 0, entry.top, 0]),
          ]),
        )
      if (entry.url) dict.set(name('A'), context.obj({ S: 'URI', URI: PDFString.of(entry.url) }))
      if (i > 0) dict.set(name('Prev'), refs[i - 1]!)
      if (i + 1 < refs.length) dict.set(name('Next'), refs[i + 1]!)
      if (entry.children) {
        const below = write(entry.children, refs[i]!)
        dict.set(name('First'), below[0]!)
        dict.set(name('Last'), below.at(-1)!)
        dict.set(name('Count'), PDFNumber.of(below.length))
      }
      context.assign(refs[i]!, dict)
    })
    return refs
  }
  const root = context.nextRef()
  const top = write(entries, root)
  context.assign(
    root,
    context.obj({ Type: 'Outlines', First: top[0]!, Last: top.at(-1)!, Count: top.length }),
  )
  catalog.set(name('Outlines'), root)
}
const BOOK: readonly Entry[] = [
  { title: 'One', page: 0, children: [{ title: 'One A', page: 1 }] },
  { title: 'Two', page: 3 },
]

const all = (testId: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
]
const texts = (testId: string) => all(testId).map((el) => el.textContent)
const ribbons = () =>
  all('pdf-ribbon').map((el) => Number(el.closest<HTMLElement>('.m-pdf-page')!.dataset.page))
const mark = () => q('view-tool-bookmark')
const back = async () => {
  act(() => window.history.back())
  await rest()
}
const openMarks = async (tab?: 'bookmarks') => {
  click(q('editor-more-btn'))
  click(q('editor-more-pdfOutline'))
  await rest()
  if (tab) click(q('pdf-marks-bookmarks'))
  await rest()
}
const answer = async (name: string) => {
  const field = q('pdf-marks-name') as HTMLInputElement
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, name)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  click(q('pdf-marks-name-ok'))
  await rest()
}
const save = (doc: PdfEditDocument) =>
  act(
    async () =>
      void (await doc.save!(
        { session: doc.editSession.getSession(), dirty: true, isUntitled: false } as never,
        false,
      )),
  )

describe('a bookmark', () => {
  it('goes on the page and off again without leaving view mode', async () => {
    const { doc, edit } = await open(await pdf(5, outline(BOOK)))
    const screen = mount(doc)
    await rest()
    expect(mark()!.getAttribute('aria-pressed')).toBe('false')
    scrollTo(scrollEl(), pageTop(2))
    await rest()
    click(mark())
    await until(() => ribbons().length > 0, 'the ribbon')
    expect(ribbons()).toEqual([2])
    expect(screen.state.mode).toBe('view')
    expect(mark()!.getAttribute('aria-pressed')).toBe('true')
    // named after the entry of the contents the page is under
    expect(edit.store.getSnapshot().bookmarks!.added.map((b) => b.title)).toEqual(['One A'])
    click(mark())
    await until(() => ribbons().length === 0, 'no ribbon')
    expect(edit.store.hasEdits()).toBe(false)
  }, 60_000)

  it('is on the page of a file that was compressed since', async () => {
    const { doc, saved } = await open(await pdf(3))
    const screen = mount(doc)
    await rest()
    click(mark())
    await until(() => ribbons().length > 0, 'the ribbon')
    await save(doc)
    await until(() => saved.length > 0, 'saved')
    screen.unmount()
    const again = await open(await packed(saved.at(-1)!))
    mount(again.doc)
    await until(() => ribbons().length > 0, 'the ribbon')
    expect(ribbons()).toEqual([0])
  }, 60_000)

  it('is listed, renamed, taken away, and there again after a save', async () => {
    const { doc, edit } = await open(await pdf(5))
    mount(doc)
    await openMarks('bookmarks')
    const said = () => q('pdf-outline-sheet')!.textContent
    await until(() => said()!.includes('아직 책갈피가 없습니다'), 'read, and there are none')
    click(q('pdf-bookmark-add'))
    await until(() => all('pdf-bookmark').length === 1, 'the row')
    // no contents: the page gives the name
    expect(texts('pdf-bookmark-row')).toEqual(['1쪽1쪽'])
    // the same page is not marked twice
    click(q('pdf-bookmark-add'))
    await rest()
    expect(all('pdf-bookmark')).toHaveLength(1)

    click(q('pdf-bookmark-more'))
    await rest()
    click(q('pdf-bookmark-rename'))
    await rest()
    await answer('Begin here')
    expect(texts('pdf-bookmark-row')).toEqual(['Begin here1쪽'])

    await save(doc)
    await until(() => !edit.store.hasEdits(), 'saved')
    await until(() => texts('pdf-bookmark-row')[0] === 'Begin here1쪽', 'read from the file')
    expect(ribbons()).toEqual([0])
    // it is an entry of the outline too, but not one of the contents
    click(q('pdf-marks-contents'))
    await rest()
    expect(texts('pdf-outline-row')).toEqual([])

    click(q('pdf-marks-bookmarks'))
    await rest()
    click(q('pdf-bookmark-more'))
    await rest()
    click(q('pdf-bookmark-remove'))
    await rest()
    expect(all('pdf-bookmark')).toHaveLength(0)
    expect(edit.store.getSnapshot().bookmarks!.removed).toEqual([{ index: 0, title: 'Begin here' }])
  }, 60_000)

  it('takes the person to its page', async () => {
    const { doc, edit } = await open(await pdf(9))
    mount(doc)
    await rest()
    act(() => void edit.services.dispatch([{ op: 'addBookmark', title: 'Far', pageIndex: 6 }]))
    await openMarks('bookmarks')
    click(q('pdf-bookmark-row'))
    await rest()
    expect(q('pdf-outline-sheet')).toBeNull()
    expect(scrollEl().scrollTop).toBe(pageTop(6) - 8)
  }, 60_000)

  it('cannot be put into a document that cannot be changed', async () => {
    const { doc } = await open(await pdf(3, outline(BOOK.slice(0, 1))), {
      readOnlyReason: 'damaged',
    })
    mount(doc)
    await rest()
    expect(mark()).toBeNull()
    await openMarks()
    expect(texts('pdf-outline-row')).toEqual(['One1', 'One A2'])
    expect(q('pdf-contents-edit')).toBeNull()
    click(q('pdf-marks-bookmarks'))
    await rest()
    expect(q('pdf-bookmark-add')).toBeNull()
  }, 60_000)
})

describe('leaving the document', () => {
  const leave = async (doc: PdfEditDocument) => act(async () => void (await doc.leaving.run()))

  it('writes the bookmarks without a question when nothing else is unsaved', async () => {
    const { doc, edit, saved } = await open(await pdf(3))
    mount(doc)
    await rest()
    act(() => void edit.services.dispatch([{ op: 'addBookmark', title: 'x', pageIndex: 1 }]))
    await leave(doc)
    expect(saved).toHaveLength(1)
    expect(edit.services.hasPendingEdits()).toBe(false)
    await leave(doc)
    expect(saved).toHaveLength(1)
  }, 60_000)

  it('leaves the question to the app when something else is', async () => {
    setWidth(1000) // the pens are in the bar at once
    const { doc, edit, saved } = await open(await pdf(3))
    const screen = mount(doc)
    await rest()
    screen.set({ mode: 'edit' })
    await rest()
    stroke(penOn(0), [
      [20, 30],
      [60, 34],
    ])
    act(() => void edit.services.dispatch([{ op: 'addBookmark', title: 'x', pageIndex: 1 }]))
    await leave(doc)
    expect(saved).toHaveLength(0)
    expect(edit.services.hasPendingEdits()).toBe(true)
  }, 60_000)

  it('leaves the question to the app when the file could not be written', async () => {
    const { doc, edit } = await open(await pdf(3))
    mount(doc)
    await rest()
    act(() => void edit.services.dispatch([{ op: 'addBookmark', title: 'x', pageIndex: 1 }]))
    vi.spyOn(edit.services, 'saveNow').mockResolvedValue(false)
    await leave(doc)
    expect(edit.services.hasPendingEdits()).toBe(true)
  }, 60_000)
})

describe('the contents', () => {
  const current = () =>
    all('pdf-outline-row').find((el) => el.getAttribute('aria-current') === 'true')?.textContent

  it('show the pages and the entry that is read, and lead to a page', async () => {
    const { doc } = await open(await pdf(5, outline(BOOK)))
    mount(doc)
    await rest()
    scrollTo(scrollEl(), pageTop(2))
    await rest()
    await openMarks()
    expect(texts('pdf-outline-row')).toEqual(['One1', 'One A2', 'Two4'])
    expect(current()).toBe('One A2')
    click(all('pdf-outline-row')[2]!)
    await rest()
    expect(scrollEl().scrollTop).toBe(pageTop(3) - 8)
    await openMarks()
    expect(current()).toBe('Two4')
  }, 60_000)

  it('are changed in edit mode, one step to undo each, and written with the bookmarks', async () => {
    const { doc, edit } = await open(await pdf(5, outline(BOOK)))
    const screen = mount(doc)
    await rest()
    act(() => void edit.services.dispatch([{ op: 'addBookmark', title: 'Mine', pageIndex: 4 }]))
    await openMarks()
    click(q('pdf-contents-edit'))
    await rest()
    expect(screen.state.mode).toBe('edit')
    expect(q('pdf-contents-sheet')).not.toBeNull()
    const entries = () =>
      all('pdf-contents-entry').map((el) => `${el.textContent}${el.dataset.depth}`)
    // each row is grip, title and menu; the grip names the entry again only by its label
    expect(entries()).toEqual(['One0', 'One A1', 'Two0'])

    click(all('pdf-contents-more')[1]!)
    await rest()
    click(q('pdf-contents-rename'))
    await rest()
    await answer('First part')
    await until(() => entries()[1] === 'First part1', 'renamed')

    click(all('pdf-contents-more')[2]!)
    await rest()
    click(q('pdf-contents-deeper'))
    await until(() => entries()[2] === 'Two1', 'one step in')

    // the arrow keys do what the grip does
    act(
      () =>
        void all('pdf-contents-grip')[2]!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
        ),
    )
    await until(() => entries()[1] === 'Two1', 'moved up')
    expect(entries()).toEqual(['One0', 'Two1', 'First part1'])
    act(() => void edit.services.undo())
    await rest()
    expect(entries()).toEqual(['One0', 'First part1', 'Two1'])

    await save(doc)
    await until(() => !edit.store.hasEdits(), 'saved')
    await until(() => entries().length === 3, 'read from the file')
    expect(entries()).toEqual(['One0', 'First part1', 'Two1'])
    await back()
    screen.set({ mode: 'view' })
    await openMarks('bookmarks')
    await until(() => all('pdf-bookmark').length === 1, 'the bookmark is still there')
    expect(texts('pdf-bookmark-row')).toEqual(['Mine5쪽'])
  }, 90_000)

  it('put the title of an entry at the top of the screen', async () => {
    const { doc } = await open(await pdf(5, outline([{ title: 'Middle', page: 2, top: 250 }])))
    mount(doc)
    await openMarks()
    click(q('pdf-outline-row'))
    await rest()
    const page = document.querySelector<HTMLElement>('.m-pdf-page[data-page="2"]')!
    const down = parseFloat(page.style.height) / 2
    expect(scrollEl().scrollTop).toBeCloseTo(pageTop(2) + down - 8, 0)
  }, 60_000)

  it('leave edit mode on when Back closes the sheet they are changed in', async () => {
    const { doc } = await open(await pdf(5, outline(BOOK)))
    const screen = mount(doc)
    await openMarks()
    click(q('pdf-contents-edit'))
    await rest()
    expect(q('pdf-contents-sheet')).not.toBeNull()
    await back()
    expect(q('pdf-contents-sheet')).toBeNull()
    expect(screen.state.mode).toBe('edit')
    await back()
    expect(screen.state.mode).toBe('view')
  }, 60_000)

  it('stay as they are when an entry opens an address', async () => {
    const { doc } = await open(
      await pdf(3, outline([...BOOK.slice(0, 1), { title: 'Site', url: 'https://example.com/' }])),
    )
    const screen = mount(doc)
    await openMarks()
    click(q('pdf-contents-edit'))
    await rest()
    expect(q('pdf-contents-sheet')).toBeNull()
    expect(screen.state.mode).toBe('view')
  }, 60_000)
})

describe('the panel of wide windows', () => {
  it('shows the pages, the contents or the bookmarks, wider for titles', async () => {
    setWidth(1000)
    const { doc } = await open(await pdf(5, outline(BOOK)))
    mount(doc)
    await rest()
    // [⋯] leads there instead of a sheet
    await openMarks()
    expect(q('pdf-outline-sheet')).toBeNull()
    expect(panel()!.querySelector('[data-wide-panel]')).not.toBeNull()
    expect(q('pdf-nav-contents')!.getAttribute('aria-checked')).toBe('true')
    expect(texts('pdf-outline-row')).toEqual(['One1', 'One A2', 'Two4'])
    click(all('pdf-outline-row')[1]!)
    await rest()
    // the panel stays, and follows the reading
    expect(all('pdf-outline-row')[1]!.getAttribute('aria-current')).toBe('true')
    scrollTo(scrollEl(), pageTop(3))
    scrollTo(scrollEl(), pageTop(3) + 40)
    await rest()
    expect(all('pdf-outline-row')[2]!.getAttribute('aria-current')).toBe('true')

    click(q('pdf-nav-bookmarks'))
    click(q('pdf-bookmark-add'))
    await until(() => all('pdf-bookmark').length === 1, 'the bookmark')
    expect(texts('pdf-bookmark-row')).toEqual(['Two4쪽'])
    click(q('pdf-nav-pages'))
    relayout()
    await rest()
    expect(panel()!.querySelector('[data-wide-panel]')).toBeNull()
    expect(q('pdf-page-panel')).not.toBeNull()
    // closed and opened again, it is where it was left
    click(q('pdf-nav-contents'))
    click(toggle())
    click(toggle())
    await rest()
    expect(all('pdf-outline-row')).toHaveLength(3)
  }, 60_000)
})
