/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  ChangeList,
  ChangeRun,
  DocumentRefusal,
  RevertResult,
} from '@genoffice/project-store/bundle-api'
import { REFUSALS } from '../src/renderer/src/project/refusal'
import { documentRow, PROJECT } from './helpers/fake-project-bundle'
import { later, openPage, textOf, type Page } from './helpers/project-tab-page'

const tx = textOf('changes')
const documents = textOf('documents')
const shell = textOf('shell')
const document_ = { projectId: PROJECT.id, path: 'sub/plan.hwp' }

let page: Page
beforeEach(() => {
  page = openPage()
})
afterEach(() => page.close())

const run = (id: string, names: string[], count: number): ChangeRun => ({
  id,
  at: '2026-12-20T05:00:00.000Z',
  shared: names.map((name) => ({ id: name, name })),
  places: Array.from({ length: count }, (_, index) => ({
    where: { area: 'table' },
    before: `${id}${index}: `,
    was: 'March 13',
    now: 'March 21',
    after: '.',
  })),
})
const listOf = (runs: ChangeRun[], more: Partial<ChangeList> = {}): ChangeList => ({
  path: document_.path,
  exists: true,
  open: false,
  runs,
  ...more,
})
const twice = () => listOf([run('new', ['Place'], 1), run('old', ['Date', 'Start'], 2)])

/** Opens the changed places from the document's row */
async function open(list: ChangeList | null): Promise<void> {
  page.bundle.changes.mockResolvedValue(list)
  await page.show({
    made: [documentRow(document_.path, { state: { kind: 'changed', count: 3 }, changed: 3 })],
  })
  await page.click(page.button(documents('confirm')))
}
const revert = () => page.row('way:revert')
const undo = () => page.row('way:undoRevert')

describe('the changed places of a document', () => {
  it('shows every alignment, the newest first, each place before and after', async () => {
    await open(twice())
    expect(page.bundle.changes).toHaveBeenCalledWith(document_)
    expect(page.title()).toBe('Changed places in plan.hwp: 3')
    const [first, second] = page.all('.project-frame')
    expect(first!.textContent).toContain('Place')
    expect(second!.textContent).toContain('Date, Start')
    expect(second!.querySelector('time')!.dateTime).toBe('2026-12-20T05:00:00.000Z')
    expect(second!.textContent).toContain('2 places')
    expect(first!.querySelector('del')!.textContent).toBe('March 13')
    expect(first!.querySelector('ins')!.textContent).toBe('March 21')
    expect(first!.textContent).toContain('Table')
    // one alignment at a time, from the newest
    expect(first!.contains(revert())).toBe(true)
    expect(revert().textContent).toContain(tx('revertNote'))
  })

  it('opens the document, and is done when the person checked it', async () => {
    await open(twice())
    await page.click(page.button(documents('openDocument')))
    expect(page.bundle.openDocument).toHaveBeenCalledWith(document_)
    await page.click(page.button(tx('confirm')))
    expect(page.bundle.confirmChanges).toHaveBeenCalledExactlyOnceWith(document_)
    expect(page.title()).toBeUndefined()
    expect(document.activeElement).toBe(page.button(documents('confirm')))
  })

  it('says what is lost when the document is open', async () => {
    await open({ ...twice(), open: true })
    expect(revert().textContent).toContain(tx('openNote'))
    page.bundle.changes.mockResolvedValue(twice())
    await page.changed()
    expect(revert().textContent).not.toContain(tx('openNote'))
  })

  it('stays when that did not work', async () => {
    page.bundle.confirmChanges.mockResolvedValue({ status: 'unwritable' })
    await open(twice())
    await page.click(page.button(tx('confirm')))
    expect(page.said()).toBe(shell('failedUnwritable'))
    expect(page.title()).toContain('plan.hwp')
  })

  it('says when there is nothing to check, or it could not be read', async () => {
    await open(null)
    expect(page.text()).toContain(tx('none'))
    expect(page.all('.is-primary')).toHaveLength(0)
    page.close()
    page = openPage()
    page.bundle.changes.mockRejectedValueOnce(new Error('no'))
    page.bundle.changes.mockResolvedValue(twice())
    await page.show({
      made: [documentRow(document_.path, { state: { kind: 'changed', count: 3 }, changed: 3 })],
    })
    await page.click(page.button(documents('confirm')))
    expect(page.text()).toContain(shell('readFailed'))
    await page.click(page.button(shell('tryAgain')))
    expect(page.all('.align-place')).toHaveLength(3)
  })
})

describe('taking back', () => {
  it('takes the newest back, once for two clicks, and offers to undo that', async () => {
    await open(twice())
    const done = later<RevertResult>()
    page.bundle.revert.mockReturnValue(done.promise)
    await page.click(page.button(tx('revert')))
    await page.click(page.button(tx('revert')))
    page.bundle.changes.mockResolvedValue(
      listOf([run('old', ['Date'], 2)], { undo: { at: '2026-12-21T05:00:00.000Z' } }),
    )
    await act(async () => done.answer({ status: 'ok' }))
    await page.settle()
    expect(page.bundle.revert).toHaveBeenCalledExactlyOnceWith({ ...document_, force: false })
    expect(page.said()).toBe(tx('reverted'))
    expect(page.title()).toBe('Changed places in plan.hwp: 2')

    await page.click(page.button(tx('undo')))
    expect(page.bundle.undoRevert).toHaveBeenCalledExactlyOnceWith({ ...document_, force: false })
    expect(page.said()).toBe(tx('undone'))
  })

  it('keeps the focus on the way back when the only alignment is gone', async () => {
    await open(listOf([run('new', ['Date'], 1)]))
    page.bundle.changes.mockResolvedValue(listOf([], { undo: { at: '2026-12-21T05:00:00.000Z' } }))
    await page.click(page.button(tx('revert')))
    expect(document.activeElement).toBe(page.button(tx('undo')))
    // nothing is left to confirm, and the document can still be looked at
    expect(page.buttons(tx('confirm'))).toHaveLength(0)
    expect(page.buttons(documents('openDocument'))).toHaveLength(1)
  })

  it.each([
    ['revert', revert],
    ['undoRevert', undo],
  ] as const)('asks in place before later edits go: %s', async (way, line) => {
    await open({ ...twice(), undo: { at: '2026-12-21T05:00:00.000Z' } })
    const label = tx(way === 'revert' ? 'revert' : 'undo')
    page.bundle[way].mockResolvedValue({ status: 'ask', reason: 'changed-since' })
    await page.click(page.button(label, line()))
    expect(line().textContent).toContain(tx('ask'))
    expect(page.said()).toBe(tx('ask'))
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0)
    // the careful answer has the focus
    expect(document.activeElement).toBe(page.button(tx('askNo')))
    await page.click(page.button(tx('askNo')))
    expect(line().textContent).not.toContain(tx('ask'))
    expect(document.activeElement).toBe(page.button(label, line()))
    expect(page.bundle[way]).toHaveBeenCalledTimes(1)

    await page.click(page.button(label, line()))
    // Escape answers the question and does not leave the view
    await page.key('Escape')
    expect(page.title()).toContain('plan.hwp')
    expect(page.buttons(tx('askNo'))).toHaveLength(0)

    await page.click(page.button(label, line()))
    page.bundle[way].mockResolvedValue({ status: 'ok' })
    await page.click(page.button(label, line()))
    expect(page.bundle[way]).toHaveBeenLastCalledWith({ ...document_, force: true })
    expect(page.buttons(tx('askNo'))).toHaveLength(0)
  })

  it('does not take the second half of a double click for an answer', async () => {
    await open(twice())
    page.bundle.revert.mockResolvedValue({ status: 'ask', reason: 'changed-since' })
    await page.click(page.button(tx('revert')))
    const again = new MouseEvent('click', { bubbles: true, detail: 2 })
    await act(async () => void page.button(tx('revert')).dispatchEvent(again))
    expect(page.bundle.revert).toHaveBeenCalledTimes(1)
  })

  it('says that an open tab still shows the old text', async () => {
    await open(twice())
    page.bundle.revert.mockResolvedValue({ status: 'ok', reopen: 'stuck' })
    await page.click(page.button(tx('revert')))
    expect(page.text()).toContain(tx('stuck'))
  })

  it.each(Object.keys(REFUSALS) as DocumentRefusal[])('says why it could not: %s', async (why) => {
    const own: Partial<Record<DocumentRefusal, string>> = {
      password: tx('whyPassword'),
      'no-copy': tx('whyNoCopy'),
      'changed-since': tx('whyChangedSince'),
    }
    await open(twice())
    page.bundle.revert.mockResolvedValue({ status: 'refused', why })
    // the copies of a document with a password go
    if (why === 'password') page.bundle.changes.mockResolvedValue(null)
    await page.click(page.button(tx('revert')))
    expect(page.text()).toContain(
      `${tx('notReverted')} ${own[why] ?? documents(REFUSALS[why].why)}`,
    )
    const { step } = REFUSALS[why]
    const message = page.one('.project-messages')
    expect(page.all('button', message)).toHaveLength(step && why !== 'password' ? 1 : 0)
    if (step !== 'again') return
    page.bundle.revert.mockResolvedValue({ status: 'ok' })
    await page.click(page.button(shell('tryAgain')))
    expect(page.bundle.revert).toHaveBeenCalledTimes(2)
    expect(page.said()).toBe(tx('reverted'))
  })

  it('says when there is nothing to take back any more, and when it broke off', async () => {
    await open(twice())
    page.bundle.revert.mockResolvedValue({ status: 'nothing' })
    await page.click(page.button(tx('revert')))
    expect(page.said()).toBe(tx('nothing'))
    page.bundle.revert.mockRejectedValue(new Error('no'))
    await page.click(page.button(tx('revert')))
    expect(page.said()).toBe(shell('failed'))
  })

  it('says nothing in another view when this one was closed meanwhile', async () => {
    await open(twice())
    const done = later<RevertResult>()
    page.bundle.revert.mockReturnValue(done.promise)
    await page.click(page.button(tx('revert')))
    await page.key('Escape')
    page.bundle.changes.mockClear()
    await act(async () => done.answer({ status: 'refused', why: 'locked' }))
    await page.settle()
    expect(page.title()).toBeUndefined()
    expect(page.bundle.changes).not.toHaveBeenCalled()
  })
})

describe('a document that is gone', () => {
  it('can only have its copy saved elsewhere, or be done with', async () => {
    await open({ ...twice(), exists: false })
    expect(page.text()).toContain(tx('gone'))
    expect(page.all('[data-row^="way:"]')).toHaveLength(0)
    expect(page.buttons(documents('openDocument'))).toHaveLength(0)
    expect(page.buttons(tx('confirm'))).toHaveLength(1)
    await page.click(page.button(tx('exportCopy')))
    expect(page.bundle.exportCopy).toHaveBeenCalledExactlyOnceWith(document_)
    page.bundle.exportCopy.mockResolvedValue({ status: 'unwritable' })
    await page.click(page.button(tx('exportCopy')))
    expect(page.said()).toBe(tx('exportFailed'))
  })
})
