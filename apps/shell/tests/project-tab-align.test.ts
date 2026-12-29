/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AlignPreview,
  AlignResult,
  CheckReason,
  ManualReason,
  PlaceWhere,
} from '@genoffice/project-store/bundle-api'
import {
  flipDocument,
  flipPlace,
  leftOutOf,
  NO_TICKING,
  shownDocuments,
  ticksOf,
  wholeState,
} from '../src/renderer/src/project/align-ticks'
import { checkText, leftText, MANUAL, whereText } from '../src/renderer/src/project/place-text'
import { projectTabStrings } from '../src/renderer/src/i18n/project-tab'
import {
  alignedDocument,
  documentRow,
  placeOf,
  previewDocument,
  previewOf,
  PROJECT,
  sharedRow,
} from './helpers/fake-project-bundle'
import { later, openPage, textOf, type Page } from './helpers/project-tab-page'

const tx = textOf('align')
const documents = textOf('documents')
const shell = textOf('shell')
const projectId = PROJECT.id

let page: Page
beforeEach(() => {
  page = openPage()
})
afterEach(() => page.close())

const check = (id: string, reason: CheckReason, more = {}) =>
  placeOf(id, { tier: 'check', reason, ...more })

/** Opens the places to align the way another window asks for them */
async function open(preview?: AlignPreview, patch = {}): Promise<void> {
  if (preview) page.bundle.preview.mockResolvedValue(preview)
  await page.show(patch)
  act(() => page.bundle.showView('align'))
  await page.settle()
}

/** The row of a place; `placeOf` starts its sentence with the id */
const line = (id: string): HTMLElement => {
  const found = page.all('.align-place').filter((node) => node.textContent?.includes(`${id}: `))
  if (found.length !== 1) throw new Error(`${found.length} rows of ${id}`)
  return found[0]!
}
const tickOf = (id: string) => page.one<HTMLInputElement>('input', line(id))
const ticked = () =>
  page
    .all('.align-place input')
    .map((node) => (node as HTMLInputElement).checked)
    .map(Number)
const head = (path: string) => page.one<HTMLInputElement>('input', page.row(`align:${path}`))
const alignButton = () => page.one<HTMLButtonElement>('.align-foot .is-primary')
const appliedIds = (call = 0) => page.bundle.apply.mock.calls[call]![0].placeIds

const two = () =>
  previewOf([
    previewDocument('a.docx', [placeOf('a1'), placeOf('a2'), check('a3', 'range')]),
    previewDocument('b.xlsx', [placeOf('b1')]),
  ])

describe('picking the places', () => {
  it('ticks the sure ones, tells why the others are not, and aligns what is ticked', async () => {
    await open(two())
    expect(page.title()).toBe('Places to align: 4')
    expect(ticked()).toEqual([1, 1, 0, 1])
    expect(line('a3').textContent).toContain(tx('whyRange'))
    expect(line('a1').querySelector('del')!.textContent).toBe('March 13')
    expect(line('a1').querySelector('ins')!.textContent).toBe('March 21')
    expect(alignButton().textContent).toBe('Align 3 places')

    await page.click(tickOf('a1'))
    await page.click(tickOf('a3'))
    await page.click(tickOf('b1'))
    expect(alignButton().textContent).toBe('Align 2 places')
    await page.click(alignButton())
    expect(page.bundle.apply).toHaveBeenCalledExactlyOnceWith({
      projectId,
      previewId: 'first',
      placeIds: ['a2', 'a3'],
    })
  })

  it('cannot be pressed with nothing ticked', async () => {
    await open(previewOf([previewDocument('a.docx', [placeOf('a1')])]))
    await page.click(tickOf('a1'))
    expect(alignButton().textContent).toBe('Align 0 places')
    expect(alignButton().disabled).toBe(true)
  })

  it('puts a whole document in and out, and shows when only a part is in', async () => {
    await open(two())
    expect([head('a.docx').checked, head('a.docx').indeterminate]).toEqual([false, true])
    expect(head('b.xlsx').checked).toBe(true)
    expect(page.row('align:a.docx').textContent).toContain('2 of 3 places')
    // every sure place is in, so it takes the document out
    await page.click(head('a.docx'))
    expect(ticked()).toEqual([0, 0, 0, 1])
    expect(head('a.docx').indeterminate).toBe(false)
    // and in again: a place to decide about is left to the person
    await page.click(head('a.docx'))
    expect(ticked()).toEqual([1, 1, 0, 1])
    await page.click(tickOf('a3'))
    expect(head('a.docx').checked).toBe(true)
  })

  it('unticks what cannot be changed together, and says so', async () => {
    const pair = [
      check('a1', 'two-items', { sharedId: 'day', others: ['due'], rivals: ['a2'] }),
      check('a2', 'two-items', { sharedId: 'due', others: ['day'], rivals: ['a1'] }),
    ]
    await open(previewOf([previewDocument('a.docx', pair)]), {
      shared: [sharedRow(), sharedRow({ id: 'due', name: 'Deadline' })],
    })
    expect(line('a1').textContent).toContain('changes it as Date')
    expect(line('a1').textContent).toContain('used for Deadline')
    await page.click(tickOf('a1'))
    expect(page.text()).not.toContain(tx('released'))
    await page.click(tickOf('a2'))
    expect(ticked()).toEqual([0, 1])
    expect(line('a1').textContent).toContain(tx('released'))
    expect(page.said()).toBe(tx('released'))
    // one of the two is all a whole document can have
    expect(head('a.docx').checked).toBe(true)
    await page.click(alignButton())
    expect(appliedIds()).toEqual(['a2'])
  })

  it('starts a document with tracked changes unticked, and says why', async () => {
    await open(
      previewOf([
        previewDocument('a.docx', [placeOf('a1'), placeOf('a2')], { tracked: true }),
        previewDocument('b.xlsx', [placeOf('b1')]),
      ]),
    )
    expect(ticked()).toEqual([0, 0, 1])
    expect(page.text()).toContain(tx('tracked'))
    // left out for another reason, so it is not remembered as left alone
    expect(page.text()).toContain(tx('local'))
    await page.click(head('a.docx'))
    expect(ticked()).toEqual([1, 1, 1])
  })

  it('says what is lost in a document that is open, with and without AI', async () => {
    const preview = previewOf([previewDocument('a.docx', [placeOf('a1')], { open: true })])
    await open(preview)
    expect(page.text()).toContain(tx('openNote'))
    page.close()
    page = openPage()
    ;(window as unknown as Record<string, unknown>).aiOfficeEditorChoice = {
      get: async () => ({ off: [], aiFeatures: false, locked: false }),
      onChange: () => () => undefined,
    }
    await open(preview)
    expect(page.text()).toContain(tx('openNoteNoAi'))
    expect(page.text()).not.toContain('AI')
  })

  it('says that places taken out will be left as they are', async () => {
    await open(two())
    expect(page.text()).toContain(tx('local'))
    await page.click(tickOf('a1'))
    expect(page.text()).toContain(tx('willKeep', { count: 1 }))
  })

  it('has every place in reach of the keyboard', async () => {
    await open(two())
    const boxes = page.all('.align-place input')
    expect(boxes.map((box) => box.tabIndex)).toEqual([0, -1, -1, 0])
    act(() => boxes[0]!.focus())
    await page.key('End')
    expect(document.activeElement).toBe(boxes[2])
    expect(boxes.map((box) => box.tabIndex)).toEqual([-1, -1, 0, 0])
    expect(page.button(tx('keep')).tabIndex).toBe(0)
    await page.key('ArrowDown')
    expect(document.activeElement).toBe(boxes[2])
    await page.key('ArrowUp')
    await page.key('Home')
    expect(document.activeElement).toBe(boxes[0])
  })
})

describe('what cannot be ticked', () => {
  it('shows similar text and places to change by hand, with one way to the document', async () => {
    await open(
      previewOf([
        previewDocument('a.docx', [placeOf('a1')], {
          near: {
            shown: [
              {
                sharedId: 'day',
                where: { area: 'body' },
                before: 'in ',
                text: 'mid-March (13)',
                after: '',
              },
            ],
            more: 7,
          },
          manual: [
            {
              sharedId: 'day',
              where: { area: 'formula', sheet: 'Sum', cell: 'C2' },
              before: '=',
              was: 'March 13',
              after: '',
              why: 'formula',
            },
          ],
        }),
      ]),
    )
    expect(page.text()).toContain('mid-March (13)')
    expect(page.text()).toContain('and 7 more places')
    expect(page.text()).toContain('Sum C2, Formula')
    expect(page.text()).toContain(tx('manualFormula'))
    expect(page.all('.align-aside input')).toHaveLength(0)
    await page.click(page.button(documents('openDocument')))
    expect(page.bundle.openDocument).toHaveBeenCalledWith({ projectId, path: 'a.docx' })
  })

  it('says why a document is left out and what to do, and aligns the others', async () => {
    await open(
      previewOf(
        [
          previewDocument('a.docx', [placeOf('a1')], { refused: 'unsaved' }),
          previewDocument('b.xlsx', [placeOf('b1')], { refused: 'locked' }),
          previewDocument('c.pptx', [placeOf('c1')], { refused: 'signed' }),
          previewDocument('d.md', [placeOf('d1')]),
        ],
        { unread: [{ path: 'sub/list.xlsx', why: 'password' }] },
      ),
    )
    expect(page.all('input')).toHaveLength(2)
    for (const why of ['whyUnsaved', 'whyLocked', 'whySigned', 'whyPassword'] as const) {
      expect(page.text(), why).toContain(documents(why))
    }
    const [save, unread] = page.buttons(documents('openDocument'))
    await page.click(save!)
    await page.click(unread!)
    expect(page.bundle.openDocument.mock.calls.map(([args]) => args.path)).toEqual([
      'a.docx',
      'sub/list.xlsx',
    ])
    page.bundle.preview.mockClear()
    await page.click(page.button(shell('tryAgain')))
    expect(page.bundle.preview).toHaveBeenCalledTimes(1)
    await page.click(alignButton())
    expect(appliedIds()).toEqual(['d1'])
  })

  it('says when a document could not be opened', async () => {
    page.bundle.openDocument.mockResolvedValue({ status: 'missing' })
    await open(previewOf([previewDocument('a.docx', [placeOf('a1')], { refused: 'recovery' })]))
    await page.click(page.button(documents('openDocument')))
    expect(page.said()).toBe(documents('openFailed', { name: 'a.docx' }))
  })
})

describe('leaving a place as it is', () => {
  const withKept = (places = [placeOf('a1'), check('a2', 'range'), check('a3', 'range')]) =>
    previewOf([previewDocument('a.docx', places, { kept: 2 })])

  it('takes the place off the list, and the next one gets the focus', async () => {
    await open(withKept())
    page.bundle.preview.mockResolvedValue(withKept([placeOf('a1'), check('a3', 'range')]))
    await page.click(page.button(tx('keep'), line('a2')))
    expect(page.bundle.keep).toHaveBeenCalledExactlyOnceWith({
      projectId,
      previewId: 'first',
      placeIds: ['a2'],
    })
    expect(page.all('.align-place')).toHaveLength(2)
    expect(document.activeElement).toBe(tickOf('a3'))
    page.bundle.preview.mockResolvedValue(withKept([placeOf('a1')]))
    await page.click(page.button(tx('keep'), line('a3')))
    expect(document.activeElement).toBe(tickOf('a1'))
  })

  it('does it once for two clicks, and says when it did not work', async () => {
    await open(withKept())
    const kept = later<{ status: 'unwritable' }>()
    page.bundle.keep.mockReturnValue(kept.promise)
    await page.click(page.button(tx('keep'), line('a2')))
    await page.click(page.button(tx('keep'), line('a2')))
    expect(page.bundle.keep).toHaveBeenCalledTimes(1)
    await act(async () => kept.answer({ status: 'unwritable' }))
    await page.settle()
    expect(page.said()).toBe(shell('failedUnwritable'))
    expect(page.all('.align-place')).toHaveLength(3)
  })

  it('shows the places left alone again', async () => {
    await open(withKept([placeOf('a1')]))
    expect(page.text()).toContain('2 places left as they are')
    page.bundle.preview.mockResolvedValue(
      previewOf([previewDocument('a.docx', [placeOf('a1'), placeOf('a9')])]),
    )
    await page.click(page.button(tx('keptAgain')))
    expect(page.bundle.forgetKept).toHaveBeenCalledExactlyOnceWith({ projectId, path: 'a.docx' })
    expect(ticked()).toEqual([1, 1])
    expect(document.activeElement).toBe(head('a.docx'))
  })

  it('forgets only what the view counts when it was opened for one item', async () => {
    page.bundle.preview.mockResolvedValue(withKept([placeOf('a1')]))
    await page.show({ shared: [sharedRow({ oldPlaces: 1 })] })
    await page.click(page.button(textOf('shared')('showOld')))
    expect(page.bundle.preview).toHaveBeenLastCalledWith({ projectId, shared: ['day'] })
    await page.click(page.button(tx('keptAgain')))
    expect(page.bundle.forgetKept).toHaveBeenCalledExactlyOnceWith({
      projectId,
      path: 'a.docx',
      shared: 'day',
    })
  })

  it('offers neither while the project’s file cannot be changed', async () => {
    await open({ ...withKept(), askShort: [{ sharedId: 'day', short: 'Hall' }] }, { newer: true })
    expect(page.buttons(tx('keep'))).toHaveLength(0)
    expect(page.buttons(tx('keptAgain'))).toHaveLength(0)
    expect(page.all('.align-short')).toHaveLength(0)
  })
})

describe('the short form', () => {
  const full = check('a2', 'no-short', { was: 'Hall', now: 'Culture centre, room 3' })
  const before = () =>
    previewOf([previewDocument('a.docx', [placeOf('a1'), full, check('a3', 'range')])], {
      askShort: [{ sharedId: 'day', short: 'Hall' }],
    })

  it('is asked above the places, and the answer keeps the ticks', async () => {
    await open(before())
    await page.click(tickOf('a1'))
    await page.click(tickOf('a3'))
    const short = page.one('.align-short')
    expect(page.one('label', short).textContent).toBe(tx('short', { short: 'Hall' }))
    // new ids: a tick belongs to a place, not to its number
    page.bundle.preview.mockResolvedValue(
      previewOf([
        previewDocument('a.docx', [
          { ...placeOf('a1'), id: 'n1' },
          { ...placeOf('a2', { was: 'Hall', now: 'Centre' }), id: 'n2' },
          { ...check('a3', 'range'), id: 'n3' },
        ]),
      ]),
    )
    await page.type(page.one('input', short), ' Centre ')
    await page.click(page.button(tx('shortSave')))
    expect(page.bundle.setShort).toHaveBeenCalledExactlyOnceWith({
      projectId,
      id: 'day',
      short: 'Centre',
    })
    expect(page.all('.align-short')).toHaveLength(0)
    expect(ticked()).toEqual([0, 1, 1])
    expect(document.activeElement).toBe(head('a.docx'))
    await page.click(alignButton())
    expect(appliedIds()).toEqual(['n2', 'n3'])
  })

  it('says what is wrong with it', async () => {
    page.bundle.setShort.mockResolvedValue({ status: 'invalid', field: 'short' })
    await open(before())
    await page.click(page.button(tx('shortSave')))
    const wrong = textOf('shared')('invalidShort')
    expect(page.one('.align-short').textContent).toContain(wrong)
    expect(page.said()).toBe(wrong)
  })
})

describe('reading again', () => {
  it('reads when something changed, keeps ticks and focus, and never shows an older answer', async () => {
    await open(two())
    await page.click(tickOf('a1'))
    const answers: ReturnType<typeof later<AlignPreview>>[] = []
    page.bundle.preview.mockImplementation(() => {
      answers.push(later<AlignPreview>())
      return answers.at(-1)!.promise
    })
    await page.changed()
    await page.changed()
    expect(answers).toHaveLength(2)
    expect(page.all('.align-place')).toHaveLength(4)
    const [a] = two().documents
    await act(async () => answers[1]!.answer(previewOf([a!], { previewId: 'newest' })))
    await act(async () => answers[0]!.answer(previewOf([], { previewId: 'older' })))
    expect(ticked()).toEqual([0, 1, 0])
    expect(document.activeElement).toBe(tickOf('a1'))
    await page.click(alignButton())
    expect(page.bundle.apply.mock.calls[0]![0].previewId).toBe('newest')
  })

  it('takes a tick back when another text would be written there now', async () => {
    await open(previewOf([previewDocument('a.docx', [check('a1', 'range')])]))
    await page.click(tickOf('a1'))
    page.bundle.preview.mockResolvedValue(
      previewOf([previewDocument('a.docx', [check('a1', 'range', { now: 'March 28' })])]),
    )
    await page.changed()
    expect(ticked()).toEqual([0])
  })

  it('says when the places could not be read, and tries again', async () => {
    page.bundle.preview.mockRejectedValueOnce(new Error('no'))
    await open()
    expect(page.text()).toContain(shell('readFailed'))
    page.bundle.preview.mockResolvedValue(two())
    await page.click(page.button(shell('tryAgain')))
    expect(page.all('.align-place')).toHaveLength(4)
  })
})

describe('the result', () => {
  const answer = (documentsDone: ReturnType<typeof alignedDocument>[]): AlignResult => ({
    status: 'ok',
    documents: documentsDone,
    kept: 0,
    references: 0,
  })

  it('stays in the view and says what was looked at, never that all is aligned', async () => {
    await open(two())
    page.bundle.apply.mockResolvedValue(
      answer([alignedDocument('a.docx', 2), alignedDocument('b.xlsx', 1)]),
    )
    page.bundle.preview.mockResolvedValue(previewOf([]))
    await page.click(alignButton())
    expect(page.one('#align-result').textContent).toBe('Aligned: 2')
    expect(document.activeElement).toBe(page.one('#align-result'))
    expect(page.said()).toBe('Aligned: 2')
    expect(page.one('.align-closing').textContent).toBe(
      `Aligned 3 places in 2 documents you make. ${tx('noneLeft')} ${tx('notLooked')}`,
    )
    expect(page.all('.is-primary')).toHaveLength(0)
    await page.click(page.button(shell('back')))
    expect(page.title()).toBeUndefined()
    for (const strings of Object.values(projectTabStrings.align)) {
      expect(Object.values(strings).join('\n')).not.toMatch(/모두 맞췄|everything is aligned/i)
    }
  })

  it('tells what is left, and only what is there', async () => {
    await open(two())
    page.bundle.apply.mockResolvedValue(answer([alignedDocument('a.docx', 2)]))
    page.bundle.preview.mockResolvedValue(
      previewOf(
        [
          previewDocument('a.docx', [check('a3', 'range')], {
            kept: 2,
            near: {
              shown: [
                { sharedId: 'day', where: { area: 'body' }, before: '', text: '13th', after: '' },
              ],
              more: 3,
            },
            manual: [
              {
                sharedId: 'day',
                where: { area: 'file-name' },
                before: '',
                was: 'March 13',
                after: '',
                why: 'file-name',
              },
            ],
          }),
        ],
        { references: 2, unread: [{ path: 'list.xlsx', why: 'password' }] },
      ),
    )
    await page.click(alignButton())
    const closing = page.one('.align-closing').textContent!
    expect(closing).not.toContain(tx('noneLeft'))
    expect(closing).toContain(
      'What is left: 1 place to decide, 4 similar texts, 1 place to change yourself, ' +
        '2 places left as they are, 1 document that could not be read.',
    )
    expect(closing).toContain(tx('references', { count: 2 }))
    expect(page.text()).toContain(documents('whyPassword'))
  })

  it('goes on when a document could not be changed, and shows its new places', async () => {
    await open(two())
    page.bundle.apply.mockResolvedValue(
      answer([
        alignedDocument('a.docx', 0, { refused: 'changed-since' }),
        alignedDocument('b.xlsx', 1, {
          reopen: 'stuck',
          left: {
            old: [
              { sharedId: 'day', where: { area: 'header' }, before: '', was: 'x', after: '' },
              { sharedId: 'day', where: { area: 'table' }, before: '', was: 'x', after: '' },
              { sharedId: 'day', where: { area: 'table' }, before: '', was: 'x', after: '' },
            ],
            check: 0,
            manual: 0,
            near: 0,
          },
        }),
      ]),
    )
    page.bundle.preview.mockResolvedValue(
      previewOf([previewDocument('a.docx', [placeOf('a1'), placeOf('new')])], {
        previewId: 'second',
      }),
    )
    // what the person decided about a document that was not changed is not asked twice
    await page.click(tickOf('a1'))
    await page.click(alignButton())
    expect(page.one('#align-result').textContent).toBe('Aligned: 1, not aligned: 1')
    expect(page.text()).toContain(tx('changedSince'))
    expect(page.text()).toContain(tx('stuck'))
    expect(page.text()).toContain('Still old: Header (1 place), Table (2 places).')
    expect(page.text()).not.toContain(tx('noneLeft'))
    expect(ticked()).toEqual([0, 1])
    await page.click(alignButton())
    expect(page.bundle.apply.mock.calls[1]![0]).toEqual({
      projectId,
      previewId: 'second',
      placeIds: ['new'],
    })
  })

  it('does not speak for more than it looked at', async () => {
    page.bundle.preview.mockResolvedValue(two())
    await page.show({ shared: [sharedRow({ oldPlaces: 1 })] })
    await page.click(page.button(textOf('shared')('showOld')))
    page.bundle.preview.mockResolvedValue(previewOf([]))
    page.bundle.apply.mockResolvedValue(
      answer([
        alignedDocument('a.docx', 2, {
          left: {
            old: [{ sharedId: 'other', where: { area: 'body' }, before: '', was: 'x', after: '' }],
            check: 0,
            manual: 0,
            near: 0,
          },
        }),
      ]),
    )
    await page.click(alignButton())
    expect(page.one('.align-closing').textContent).toContain(tx('noneLeftOf', { names: 'Date' }))
  })

  it('claims nothing until the documents were read again', async () => {
    await open(two())
    const after = later<AlignPreview>()
    page.bundle.apply.mockResolvedValue(answer([alignedDocument('a.docx', 2)]))
    page.bundle.preview.mockReturnValue(after.promise)
    await page.click(alignButton())
    expect(page.text()).toContain(tx('lookingAgain'))
    expect(page.all('.align-closing, .align-place')).toHaveLength(0)
    await act(async () => after.refuse(new Error('no')))
    await page.settle()
    expect(page.text()).toContain(tx('lookFailed'))
    page.bundle.preview.mockResolvedValue(previewOf([]))
    await page.click(page.button(shell('tryAgain')))
    expect(page.text()).toContain(tx('noneLeft'))
  })

  it('runs once for two clicks, keeps the focus, and drops what was read before', async () => {
    await open(two())
    const run = later<AlignResult>()
    page.bundle.apply.mockReturnValue(run.promise)
    const button = alignButton()
    await page.click(button)
    expect(button.textContent).toBe(tx('aligning'))
    expect(document.activeElement).toBe(button)
    await page.click(button)
    await page.click(tickOf('a1'))
    expect(ticked()).toEqual([1, 1, 0, 1])
    expect(page.bundle.apply).toHaveBeenCalledTimes(1)
    // asked while the documents were being written
    const old = later<AlignPreview>()
    page.bundle.preview.mockReturnValueOnce(old.promise)
    await page.changed()
    const after = later<AlignPreview>()
    page.bundle.preview.mockReturnValue(after.promise)
    await act(async () => run.answer(answer([alignedDocument('a.docx', 2)])))
    await act(async () => old.answer(two()))
    expect(page.all('.align-place')).toHaveLength(0)
    expect(page.text()).toContain(tx('lookingAgain'))
    await act(async () => after.answer(previewOf([])))
    expect(page.text()).toContain(tx('noneLeft'))
  })

  it.each([
    ['busy', tx('busy')],
    ['stale', tx('stale')],
    ['missing', shell('failedMissing')],
    ['invalid', tx('broken')],
  ] as const)('says it and finds the places again: %s', async (status, sentence) => {
    await open(two())
    page.bundle.apply.mockResolvedValue({ status })
    page.bundle.preview.mockResolvedValue({ ...two(), previewId: 'second' })
    await page.click(alignButton())
    expect(page.said()).toBe(sentence)
    expect(page.all('#align-result')).toHaveLength(0)
    await page.click(alignButton())
    expect(page.bundle.apply.mock.calls[1]![0].previewId).toBe('second')
  })

  it('shows what is left when aligning broke off', async () => {
    await open(two())
    page.bundle.apply.mockRejectedValue(new Error('no'))
    page.bundle.preview.mockResolvedValue(previewOf([two().documents[1]!]))
    await page.click(alignButton())
    expect(page.said()).toBe(tx('broken'))
    expect(page.all('.align-place')).toHaveLength(1)
  })

  it('leaves the other view alone when it was closed while it ran', async () => {
    await open(two())
    const run = later<AlignResult>()
    page.bundle.apply.mockReturnValue(run.promise)
    await page.click(alignButton())
    await page.key('Escape')
    page.bundle.preview.mockClear()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await act(async () => run.answer(answer([alignedDocument('a.docx', 2)])))
    await page.settle()
    expect(page.title()).toBeUndefined()
    expect(page.bundle.preview).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('starts anew when it is asked for again: the result was about other places', async () => {
    await open(two())
    page.bundle.preview.mockResolvedValue(previewOf([]))
    page.bundle.apply.mockResolvedValue(answer([alignedDocument('a.docx', 2)]))
    await page.click(alignButton())
    expect(page.all('.align-closing')).toHaveLength(1)
    await open(two())
    expect(page.all('.align-closing')).toHaveLength(0)
    expect(page.title()).toBe('Places to align: 4')
  })

  it('does not call a document clean that is gone', async () => {
    const row = documentRow('a.docx', { state: { kind: 'old', count: 1 } })
    page.bundle.preview.mockResolvedValue(previewOf([previewDocument('a.docx', [placeOf('a1')])]))
    await page.show({ made: [row] })
    await page.click(page.button(documents('showOld'), page.row('document:a.docx')))
    page.bundle.preview.mockResolvedValue(previewOf([]))
    page.bundle.snapshot = { ...page.bundle.snapshot, made: [] }
    await page.changed()
    expect(page.text()).toContain(documents('whyGone'))
    expect(page.text()).not.toContain(tx('noneLeftHere'))
  })

  it('offers no aligning that a newer app’s file would refuse', async () => {
    await open(two(), { newer: true })
    expect(alignButton().disabled).toBe(true)
    expect(page.text()).toContain(shell('newer'))
  })

  it('says it when there is nothing to align', async () => {
    await open(previewOf([]))
    expect(page.title()).toBe(tx('title'))
    expect(page.one('.align-closing').textContent).toBe(`${tx('noneLeft')} ${tx('notLooked')}`)
  })
})

describe('the texts of places', () => {
  it('name every area, with its slide, sheet and cell', () => {
    const say = (where: PlaceWhere) => whereText(tx, where)
    expect(say({ area: 'table' })).toBe('Table')
    expect(say({ area: 'slide', slide: 3 })).toBe('Slide 3')
    expect(say({ area: 'notes', slide: 3 })).toBe('Slide 3, Notes')
    expect(say({ area: 'cell', sheet: 'Sum', cell: 'C2' })).toBe('Sum C2')
    expect(say({ area: 'sheet-header', sheet: 'Sum' })).toBe('Sum, Header or footer')
    expect(say({ area: 'sheet-name', sheet: 'Sum' })).toBe('Sheet name')
    expect(say({ area: 'comment', sheet: 'Sum', cell: 'C2' })).toBe('Sum C2, Comment')
  })

  it('have one sentence of their own for each reason', () => {
    const reasons: Record<CheckReason, true> = {
      'other-year-word': true,
      'other-year-nearby': true,
      'two-digit-year': true,
      'no-weekday': true,
      'wrong-weekday': true,
      'unknown-weekday': true,
      'day-month-order': true,
      'no-meridiem': true,
      range: true,
      'bare-number': true,
      inexact: true,
      'part-of-word': true,
      'no-short': true,
      'same-as-other': true,
      'two-items': true,
      'repeated-column': true,
      'number-cell': true,
      'kept-before': true,
    }
    const names = new Map([['due', 'Deadline']])
    const said = (Object.keys(reasons) as CheckReason[]).map((reason) =>
      checkText(tx, { reason, sharedId: 'day', others: ['due'] }, names),
    )
    expect(new Set(said).size).toBe(said.length)
    expect(said.filter((text) => text!.includes('Deadline'))).toHaveLength(2)
    expect(checkText(tx, { sharedId: 'day', others: ['due'] }, names)).toBeNull()
    const manual = (Object.keys(MANUAL) as ManualReason[]).map((why) => tx(MANUAL[why]))
    expect(new Set(manual).size).toBe(9)
  })

  it('count what is left in many kinds of places', () => {
    const cells = ['A1', 'A2', 'A3', 'A4', 'A5'].map((cell) => ({
      where: { area: 'cell' as const, sheet: 'S', cell },
    }))
    expect(leftText(tx, cells)).toBe(
      'Still old: S A1 (1 place), S A2 (1 place), S A3 (1 place), 2 more places.',
    )
  })
})

describe('the ticks of places', () => {
  it('tell the same sentence apart when it stands in a document twice', () => {
    const same = { before: '', after: '' }
    const [document] = shownDocuments([
      previewDocument('a.docx', [placeOf('1', same), placeOf('2', same)]),
    ])
    const [first, second] = document!.places
    expect(first!.key).not.toBe(second!.key)
    const next = flipPlace(document!, NO_TICKING, second!.key)
    expect([...ticksOf([document!], next)]).toEqual([first!.key])
  })

  it('never have two that exclude each other, whatever was ticked', () => {
    const [document] = shownDocuments([
      previewDocument('a.docx', [
        placeOf('1', { rivals: ['2'] }),
        placeOf('2', { rivals: ['1'] }),
        placeOf('3'),
      ]),
    ])
    const [one, two, three] = document!.places.map(({ key }) => key)
    expect([...ticksOf([document!], NO_TICKING)]).toEqual([one, three])
    const second = flipPlace(document!, NO_TICKING, two!)
    expect(new Set(ticksOf([document!], second))).toEqual(new Set([two, three]))
    expect(wholeState(document!, ticksOf([document!], second))).toBe('all')
    const none = flipDocument(document!, second)
    expect(ticksOf([document!], none).size).toBe(0)
    expect(ticksOf([document!], flipDocument(document!, none)).size).toBe(2)
  })

  it('count what main will leave alone: sure places of the items being aligned', () => {
    const shown = shownDocuments([
      previewDocument('a.docx', [
        placeOf('1'),
        placeOf('2', { sharedId: 'place' }),
        placeOf('3', { sharedId: 'place', others: ['day'] }),
      ]),
      previewDocument('b.docx', [placeOf('4')], { tracked: true }),
      previewDocument('c.docx', [placeOf('5')], { refused: 'locked' }),
    ])
    const [one, two, three] = shown[0]!.places.map(({ key }) => key)
    expect(leftOutOf(shown, new Set([one!]))).toBe(1)
    expect(leftOutOf(shown, new Set([one!, three!]))).toBe(1)
    expect(leftOutOf(shown, new Set([one!, two!, three!]))).toBe(0)
    expect(leftOutOf(shown, new Set())).toBe(0)
  })
})
