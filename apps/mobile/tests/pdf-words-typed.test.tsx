// The lasso's [To text] and the sheet that asks before the model is fetched: what the menu offers,
// the words that can be corrected, a text box in the place of the strokes in one undo step, the
// copy, the refusals, and a download that goes on without its sheet.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import { resetWritingModel } from '../src/renderer/editors/pdf/features/ink/words/writingModel'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { HandwritingPhone } from './helpers/handwritingPhone'
import {
  click,
  mountStudy,
  openStudy,
  penStroke,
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

const ink = (paths: number[][], over: object = {}): DrawingInput =>
  ({
    kind: 'ink',
    pageIndex: 0,
    color: [0.8, 0, 0],
    width: 1.5,
    tool: 'fountain',
    paths,
    ...over,
  }) as DrawingInput
/** Letters of 12 points, two strokes each */
const word = (x: number, y: number, letters: number) =>
  Array.from({ length: letters }, (_, i) => x + i * 11).flatMap((at) => [
    ink([[at, y, at + 8, y + 12]]),
    ink([[at + 1, y + 11, at + 9, y + 0.5]]),
  ])

async function picked(phone: HandwritingPhone, strokes: DrawingInput[]) {
  const study = await openStudy(await textPdf(['One']), phone)
  study.edit.services.dispatch(strokes.map((drawing) => ({ op: 'addDrawing', drawing })))
  mountStudy(study.doc, 'edit')
  await click('pdf-tool-lasso')
  await settle()
  penStroke(q('pdf-ink-lasso-layer-0')!, [
    [-5, -5],
    [2000, -5],
    [2000, 2000],
    [-5, 2000],
    [-5, -5],
  ])
  await settle()
  expect(q('pdf-ink-lasso-menu')).not.toBeNull()
  return study
}
const drawings = (study: Awaited<ReturnType<typeof picked>>) =>
  study.edit.store.getSnapshot().drawings.map(({ input }) => input)
const field = () => q('pdf-words-text') as HTMLTextAreaElement
const write = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      field(),
      text,
    )
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })

describe('handwriting to text from the lasso', () => {
  it('puts a text box in the place of the strokes, and one undo brings them back', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata', 'sonota'], 8: ['fugue'] }
    const marker = ink([[60, 405, 200, 405]], { tool: 'highlighter', opacity: 0.4 })
    const strokes = [...word(80, 400, 3), ...word(80, 360, 4), marker]
    const study = await picked(phone, strokes)
    await click('pdf-ink-lasso-type')
    await until(() => expect(field()?.value).toBe('sonata\nfugue'))
    expect(q('pdf-words-typed')!.textContent).toContain(ko('pdfWordsCorrect'))
    await write('Sonata\nfugue')
    await click('pdf-words-box')
    // the marker is no writing: it stays
    await until(() => expect(drawings(study).map(({ kind }) => kind)).toEqual(['ink', 'freetext']))
    const box = drawings(study)[1] as Extract<DrawingInput, { kind: 'freetext' }>
    expect(JSON.stringify(box)).toContain('Sonata')
    expect(box.color).toEqual([0.8, 0, 0])
    expect(q('pdf-words-typed')).toBeNull()

    act(() => void study.edit.store.undo())
    expect(drawings(study)).toHaveLength(strokes.length)
    expect(drawings(study).every(({ kind }) => kind === 'ink')).toBe(true)
  })

  it('copies the words and leaves the strokes', async () => {
    const phone = new HandwritingPhone()
    phone.says = { 6: ['sonata'] }
    const study = await picked(phone, word(80, 400, 3))
    await click('pdf-ink-lasso-type')
    await until(() => expect(field()?.value).toBe('sonata'))
    await click('pdf-words-copy')
    await until(() => expect(phone.copied).toEqual(['sonata']))
    expect(study.toasts.at(-1)!.message).toBe(ko('pdfWordsCopied'))
    expect(drawings(study)).toHaveLength(6)
  })

  it('is not offered when none of it is writing', async () => {
    await picked(new HandwritingPhone(), [
      ink([[60, 405, 200, 405]], { tool: 'highlighter', opacity: 0.4 }),
    ])
    expect(q('pdf-ink-lasso-copy')).not.toBeNull()
    expect(q('pdf-ink-lasso-type')).toBeNull()
  })

  it('says that nothing was read, and lets the person write it', async () => {
    const study = await picked(new HandwritingPhone(), word(80, 400, 3))
    await click('pdf-ink-lasso-type')
    await until(() => expect(q('pdf-words-typed')?.textContent).toContain(ko('pdfWordsNothing')))
    expect((q('pdf-words-box') as HTMLButtonElement).disabled).toBe(true)
    await write('sonata')
    await click('pdf-words-box')
    await until(() => expect(drawings(study).map(({ kind }) => kind)).toEqual(['freetext']))
  })
})

describe('asking before the model is fetched', () => {
  it('says what goes where, fetches over Wi-Fi alone, and goes on to the words', async () => {
    const phone = new HandwritingPhone()
    phone.ready = []
    phone.says = { 6: ['sonata'] }
    const asked: object[] = []
    let arrive = (_word: string | null) => {}
    phone.download = (args) => {
      asked.push(args)
      return new Promise((done) => (arrive = done))
    }
    await picked(phone, word(80, 400, 3))
    await click('pdf-ink-lasso-type')
    await until(() => expect(q('pdf-words-model')).not.toBeNull())
    expect(q('pdf-words-model')!.textContent).toContain(ko('pdfWordsMlKit'))
    expect(phone.linesAsked).toEqual([])
    await click('pdf-words-get')
    await settle()
    expect(asked).toEqual([{ tag: 'ko', wifiOnly: true }])
    expect(q('pdf-words-model')!.textContent).toContain(ko('pdfWordsGettingOn'))
    // refused, said in the sheet, and tried again
    await act(async () => arrive('no-wifi'))
    await until(() => expect(q('pdf-words-model')!.textContent).toContain(ko('pdfWordsNoWifi')))
    await click('pdf-words-get')
    await settle()
    await act(async () => arrive(null))
    await until(() => expect(field()?.value).toBe('sonata'))
  })

  it('goes on fetching without the sheet, and says when it is there', async () => {
    const phone = new HandwritingPhone()
    phone.ready = []
    let arrive = () => {}
    phone.download = () => new Promise((done) => (arrive = () => done(null)))
    const study = await picked(phone, word(80, 400, 3))
    await click('pdf-ink-lasso-type')
    await until(() => expect(q('pdf-words-model')).not.toBeNull())
    await click('pdf-words-get')
    await settle()
    const close = [...q('pdf-words-model')!.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === ko('pdfOcrClose'),
    )!
    await act(async () => close.click())
    await until(() => expect(q('pdf-words-model')).toBeNull())
    await act(async () => arrive())
    await until(() => expect(study.toasts.at(-1)?.message).toBe(ko('pdfWordsReady')))
    expect(q('pdf-words-typed')).toBeNull()
  })

  it('asks nothing where the phone reads writing by itself, and says where it cannot', async () => {
    const phone = new HandwritingPhone()
    phone.engine = null
    const study = await picked(phone, word(80, 400, 3))
    await click('pdf-ink-lasso-type')
    await until(() => expect(study.toasts.at(-1)?.message).toBe(ko('pdfWordsNotHere')))
    expect(q('pdf-words-model')).toBeNull()
  })
})
