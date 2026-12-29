// Finding handwriting in the find bar, together with the text of the document: the count, the marks
// on the page, the results that grow while pages are read, and the offer to fetch the model.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { SearchMatch } from '../../pdf/src/renderer/search'
import { getPdfEngine } from '../src/renderer/editors/pdf/engine'
import type { WritingHit } from '../src/renderer/editors/pdf/features/ink/words/writingSearch'
import { hitsByPage } from '../src/renderer/editors/pdf/view/PdfSearchBar'
import {
  documentWriting,
  resetWritingModel,
} from '../src/renderer/editors/pdf/features/ink/words/writingModel'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { HandwritingPhone } from './helpers/handwritingPhone'
import { packed } from './helpers/packedPdf'
import {
  click,
  docState,
  mountStudy,
  openStudy,
  q,
  setUpStudy,
  settle,
  tearDownStudy,
  textPdf,
  until,
} from './helpers/pdfStudy'

vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: false }))
vi.setConfig({ testTimeout: 60_000 })

const ko = (key: MobileStringKey) => translateMobile('ko', key)
beforeEach(() => {
  resetWritingModel()
  setUpStudy()
})
afterEach(tearDownStudy)

/** Letters of 12 points, two strokes each */
const word = (pageIndex: number, y: number, letters: number): DrawingInput[] =>
  Array.from({ length: letters }, (_, i) => 80 + i * 11).flatMap((x) =>
    [
      [x, y, x + 8, y + 12],
      [x + 1, y + 11, x + 9, y + 0.5],
    ].map(
      (path) =>
        ({
          kind: 'ink',
          pageIndex,
          color: [0, 0, 0],
          width: 1.5,
          tool: 'fountain',
          paths: [path],
        }) as DrawingInput,
    ),
  )
/** A file in which these strokes are saved */
async function written(pages: string[], strokes: DrawingInput[]) {
  const study = await openStudy(await textPdf(pages))
  study.edit.services.dispatch(strokes.map((drawing) => ({ op: 'addDrawing', drawing })))
  expect(await study.doc.save!(docState(), false)).toBe(true)
  // the reader belongs to the phone of this document: the next one has another
  resetWritingModel()
  return study.saved.at(-1)!
}
const find = async (query: string) => {
  await click('editor-more-btn')
  await click('editor-more-pdfSearch')
  await type(query)
}
const type = (query: string) =>
  act(async () => {
    const input = q('pdf-search-input') as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const count = () => q('pdf-search-count')!.textContent
const hit = ko('pdfWordsHit')

describe('finding handwriting', () => {
  it('goes through text and handwriting page by page, and says which it is', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata form'], 8: ['a Sonata'], 10: ['fugue'] }
    const bytes = await written(
      ['The sonata', 'Nothing'],
      [...word(0, 300, 3), ...word(1, 300, 4), ...word(1, 200, 5)],
    )
    const first = await openStudy(bytes, phone)
    mountStudy(first.doc, 'view')
    await find('sonata')
    await until(() => expect(count()).toBe('1 / 3'))
    // the page on screen is read first
    expect(phone.linesAsked[0]).toBe(6)
    await click('pdf-search-next')
    expect(count()).toBe(`2 / 3 · ${hit}`)
    await click('pdf-search-next')
    expect(count()).toBe(`3 / 3 · ${hit}`)
    await click('pdf-search-next')
    expect(count()).toBe('1 / 3')

    // what was read is not read again
    const { length } = phone.linesAsked
    await type('fugue')
    await until(() => expect(count()).toBe(`1 / 1 · ${hit}`))
    expect(phone.linesAsked).toHaveLength(length)
    // nor when the document is opened again
    const again = await openStudy(bytes, phone)
    expect(documentWriting(again.edit.services)!.model).toBe(
      documentWriting(first.edit.services)!.model,
    )
  })

  it('finds it in a file that was compressed since', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata form'] }
    const { doc } = await openStudy(await packed(await written(['One'], word(0, 300, 3))), phone)
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(count()).toBe(`1 / 1 · ${hit}`))
  })

  it('stays where the person is while more is found, and stops with the bar', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata'], 8: ['sonata'] }
    let letGo = () => {}
    phone.gate = new Promise((done) => (letGo = done))
    const bytes = await written(['One', 'The sonata'], [...word(0, 300, 3), ...word(1, 300, 4)])
    const { doc } = await openStudy(bytes, phone)
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(count()).toBe('1 / 1'))
    await act(async () => letGo())
    // the one on the first page is before it now
    await until(() => expect(count()).toBe('2 / 3'))
  })

  it('stops reading when the bar is closed', async () => {
    const phone = new HandwritingPhone()
    let letGo = () => {}
    phone.gate = new Promise((done) => (letGo = done))
    const bytes = await written(['One', 'Two'], [...word(0, 100, 5), ...word(1, 100, 7)])
    const { doc } = await openStudy(bytes, phone)
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(phone.linesAsked).toEqual([10]))
    const close = [...q('pdf-search-bar')!.querySelectorAll('button')].at(-1)!
    await act(async () => close.click())
    expect(q('pdf-search-bar')).toBeNull()
    await act(async () => letGo())
    await settle(100)
    expect(phone.linesAsked).toEqual([10])
  })

  it('finds what was just written, and not what was erased', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata'] }
    const { doc, edit } = await openStudy(await textPdf(['One']), phone)
    edit.services.dispatch(word(0, 300, 3).map((drawing) => ({ op: 'addDrawing', drawing })))
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(count()).toBe(`1 / 1 · ${hit}`))
    act(() => void edit.store.undo())
    await until(() => expect(count()).toBe(ko('pdfViewSearchNone')))
  })

  it('asks the phone nothing for a file without ink', async () => {
    const phone = new HandwritingPhone()
    phone.ready = []
    const { doc } = await openStudy(await textPdf(['One']), phone)
    const read = vi.spyOn(getPdfEngine(), 'readSavedAnnots')
    mountStudy(doc, 'view')
    await settle(200)
    read.mockClear()
    await find('sonata')
    await until(() => expect(count()).toBe(ko('pdfViewSearchNone')))
    expect(phone.calls.some(({ command }) => command.startsWith('mobile_handwriting'))).toBe(false)
    expect(read).not.toHaveBeenCalled()
    expect(q('pdf-words-offer')).toBeNull()
  })
})

describe('what is marked on a page', () => {
  it('keeps the lines of handwriting apart from the words that were searched for', () => {
    const text = {
      pageIndex: 0,
      start: 4,
      length: 6,
      rects: [[1, 1, 9, 9]],
    } as unknown as SearchMatch
    const line = (pageIndex: number): WritingHit => ({
      pageIndex,
      rects: [[20, 20, 90, 32]],
      text: 'sonata',
    })
    const hits = hitsByPage([text, line(0), line(1)], 1, 'sonata')
    // the text without the pages looks for the words under `rects`
    expect(hits.get(0)).toEqual({
      rects: [[1, 1, 9, 9]],
      activeRects: [],
      written: [{ rect: [20, 20, 90, 32], active: true }],
      query: 'sonata',
    })
    expect(hits.get(1)).toEqual({
      rects: [],
      activeRects: [],
      written: [{ rect: [20, 20, 90, 32], active: false }],
    })
  })
})

describe('the offer to find handwriting too', () => {
  it('leads to the sheet, and the handwriting is found once the model came', async () => {
    const phone = new HandwritingPhone()
    phone.ready = []
    phone.says = { 6: ['sonata'] }
    const { doc } = await openStudy(await written(['One'], word(0, 300, 3)), phone)
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(q('pdf-words-offer')).not.toBeNull())
    await until(() => expect(count()).toBe(ko('pdfViewSearchNone')))
    await click('pdf-words-offer-find')
    await until(() => expect(q('pdf-words-model')).not.toBeNull())
    await click('pdf-words-get')
    await until(() => expect(count()).toBe(`1 / 1 · ${hit}`))
    expect(q('pdf-words-model')).toBeNull()
    expect(q('pdf-words-offer')).toBeNull()
  })

  it('does not come back in this document once it was closed', async () => {
    const phone = new HandwritingPhone()
    phone.ready = []
    const { doc } = await openStudy(await written(['One'], word(0, 300, 3)), phone)
    mountStudy(doc, 'view')
    await find('sonata')
    await until(() => expect(q('pdf-words-offer')).not.toBeNull())
    await click('pdf-words-offer-close')
    expect(q('pdf-words-offer')).toBeNull()
    const close = [...q('pdf-search-bar')!.querySelectorAll('button')].at(-1)!
    await act(async () => close.click())
    await find('sonata')
    await until(() => expect(count()).toBe(ko('pdfViewSearchNone')))
    await settle(200)
    expect(q('pdf-words-offer')).toBeNull()
  })
})
