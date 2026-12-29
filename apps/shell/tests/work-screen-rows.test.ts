/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { WorkState, WorkStop } from '@genoffice/project-store/work-api'
import { documentRow, snapshotOf } from './helpers/fake-project-bundle'
import { documentAt, madeAt, workOf } from './helpers/fake-project-work'
import { WorkPage } from './helpers/work-page'
import { workText } from '../src/renderer/src/project/work/work-text'

/** The lines of the documents the AI writes, and the one above them, on the project's first screen */

const page = WorkPage.use()
const tx = (key: Parameters<typeof workText>[1], params?: Parameters<typeof workText>[2]) =>
  workText('en', key, params)
const stopped = (stop: WorkStop, started = true): WorkState => ({ kind: 'stopped', stop, started })
const message = () => page.one('.project-messages').textContent

describe('a line', () => {
  it.each<[WorkState, string, string[]]>([
    [
      { kind: 'waiting', for: { how: 'turn', name: 'Plan.hwpx' } },
      'Starts after Plan',
      ['Take off'],
    ],
    [
      { kind: 'waiting', for: { how: 'after', name: 'Plan.hwpx' } },
      'Starts when Plan is done',
      ['Take off'],
    ],
    [{ kind: 'waiting', for: { how: 'memory' } }, tx('waitsMemory'), ['Take off']],
    [{ kind: 'waiting', for: { how: 'connection' } }, tx('waitsConnection'), ['Take off']],
    [{ kind: 'waiting' }, tx('waitsSoon'), ['Take off']],
    [
      { kind: 'writing', step: 'reading', file: 'old/Budget.xlsx' },
      'Reading Budget.xlsx',
      ['Stop'],
    ],
    [{ kind: 'writing', step: 'writing' }, tx('stepWriting'), ['Stop']],
    [{ kind: 'writing', step: 'building' }, tx('stepBuilding'), ['Stop']],
    [{ kind: 'asking', count: 2 }, tx('asks'), ['Answer']],
    [stopped({ why: 'limit', kind: 'rate-limit' }), tx('stopLimit'), ['Go on', '']],
    [stopped({ why: 'limit', kind: 'rate-limit' }, false), tx('notStarted'), ['Go on', '']],
    [stopped({ why: 'app-closed' }), tx('stopClosed'), ['Go on', '']],
    [stopped({ why: 'drive' }, false), tx('stopDrive'), ['Go on', '']],
    [stopped({ why: 'failed', reason: 'build' }), tx('stopBuild'), ['Go on', '']],
  ])('tells %o', async (state, text, buttons) => {
    await page.show(workOf([documentAt('budget', state)]))
    const line = page.row('work:budget')
    expect(line.querySelector('.project-row-sub')?.textContent).toBe(text)
    expect(page.buttons(line)).toEqual(buttons)
    // every button says which document it is about
    for (const button of page.all('button', line)) {
      expect(button.getAttribute('aria-label')).toContain('Budget.xlsx')
    }
  })

  it('is one for a made document, marked as new until it was opened', async () => {
    page.bundle.snapshot = snapshotOf({
      made: [documentRow('Notes.docx'), documentRow('Plan.hwpx')],
    })
    const writing = documentAt('budget', { kind: 'writing', step: 'writing' })
    await page.show(workOf([madeAt('plan'), writing]))
    expect(page.rows()).toEqual(['document:Plan.hwpx', 'work:budget', 'document:Notes.docx'])
    const line = page.row('document:Plan.hwpx')
    expect(line.textContent).toContain('Made from Plan 2026')
    expect(line.textContent).toContain(tx('isNew'))
    await page.click(page.button('Open', line))
    expect(page.bundle.openDocument).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
    await page.update(workOf([madeAt('plan', true), writing]))
    // looked at, it stays where it is as long as the work goes on
    expect(page.rows()).toEqual(['document:Plan.hwpx', 'work:budget', 'document:Notes.docx'])
    expect(page.row('document:Plan.hwpx').textContent).not.toContain(tx('isNew'))
    await page.update(workOf([]))
    expect(page.rows()).toEqual(['document:Notes.docx', 'document:Plan.hwpx'])
  })

  it('keeps the focus when the document is there', async () => {
    await page.show(workOf([documentAt('plan', { kind: 'writing', step: 'building' })]))
    act(() => page.row('work:plan').focus())
    page.bundle.snapshot = snapshotOf({ made: [documentRow('Plan.hwpx')] })
    act(() => page.bundle.changed())
    await page.update(workOf([madeAt('plan')]))
    expect(document.activeElement).toBe(page.row('document:Plan.hwpx'))
    await page.key('Enter')
    expect(page.bundle.openDocument).toHaveBeenCalledWith({ projectId: 'p1', path: 'Plan.hwpx' })
  })

  it('answers to the keys of the list, and opens nothing where there is no file', async () => {
    await page.show(
      workOf([
        documentAt('plan', { kind: 'writing', step: 'writing' }),
        documentAt('notice', { kind: 'asking', count: 1 }),
      ]),
    )
    act(() => page.row('work:plan').focus())
    await page.key('Enter')
    await page.key(' ')
    expect(page.bundle.openDocument).not.toHaveBeenCalled()
    await page.key('ArrowDown')
    expect(document.activeElement).toBe(page.row('work:notice'))
    await page.key('Enter')
    expect(page.title()).toBe('Notice.docx')
  })

  it('stops a document, and leaves the focus on its line', async () => {
    await page.show(workOf([documentAt('plan', { kind: 'writing', step: 'writing' })]))
    page.work.stop.mockImplementation(async () => {
      page.work.snapshot = workOf([documentAt('plan', stopped({ why: 'person' }))])
    })
    await page.click(page.button(tx('stop')))
    expect(page.work.stop).toHaveBeenCalledWith({ projectId: 'p1', id: 'plan' })
    expect(page.row('work:plan').textContent).toContain(tx('stopPerson'))
    expect(document.activeElement).toBe(page.row('work:plan'))
  })

  it('goes with the focus on the next one', async () => {
    const waiting = ['plan', 'budget', 'notice'].map((id) => documentAt(id, { kind: 'waiting' }))
    await page.show(workOf(waiting))
    page.work.remove.mockImplementation(async (args) => {
      const { id } = args as { id: string }
      page.work.snapshot = workOf(waiting.filter((each) => each.id !== id))
    })
    await page.click(page.button(tx('takeOff'), page.row('work:budget')))
    expect(document.activeElement).toBe(page.row('work:notice'))
  })

  it('has "Take off" in the menu of a stopped one', async () => {
    await page.show(workOf([documentAt('plan', stopped({ why: 'person' }))]))
    await page.click(page.one('[aria-haspopup="menu"]', page.row('work:plan')))
    const items = page.all('[role="menuitem"]')
    expect(items.map((node) => node.textContent)).toEqual([tx('takeOff')])
    await page.click(items[0]!)
    expect(page.work.remove).toHaveBeenCalledWith({ projectId: 'p1', id: 'plan' })
  })

  it('goes on, or says why it does not', async () => {
    await page.show(workOf([documentAt('plan', stopped({ why: 'person' }))]))
    page.work.resume.mockResolvedValueOnce({ status: 'gone' })
    await page.click(page.button(tx('resume')))
    expect(message()).toBe(tx('documentGone'))
    page.work.resume.mockResolvedValueOnce({ status: 'checking' })
    await page.click(page.button(tx('resume')))
    expect(page.button(tx('resume')).getAttribute('aria-busy')).toBe('true')
    expect(message()).toBe(tx('checking'))
    await page.settle(1_000)
    expect(page.work.resume).toHaveBeenCalledTimes(3)
    expect(page.work.resume).toHaveBeenLastCalledWith({ projectId: 'p1', id: 'plan' })
    expect(message()).toBe('')
  })
})

describe('the line above', () => {
  const limit = stopped({ why: 'limit', kind: 'rate-limit', provider: 'claude-code' })

  it('is read out as a whole only when it says something else', async () => {
    const work = (step: 'reading' | 'writing') =>
      workOf([madeAt('plan'), documentAt('budget', { kind: 'writing', step })])
    await page.show(work('reading'))
    const region = page.all('.work-notices [role="status"]').find((node) => node.textContent)!
    expect(region.textContent).toBe('1 of 2 documents done. One is being written.')
    expect(region.querySelector('button')).toBeNull()
    const heard = vi.fn()
    const watch = new MutationObserver(heard)
    watch.observe(region, { childList: true, characterData: true, subtree: true })
    await page.update(work('writing'))
    expect(heard).not.toHaveBeenCalled()
    await page.update(workOf([madeAt('plan'), documentAt('budget', { kind: 'asking', count: 1 })]))
    expect(heard).toHaveBeenCalled()
    expect(region.isConnected).toBe(true)
    watch.disconnect()
  })

  it('stops all, and has the way on under the same place of the keyboard', async () => {
    await page.show(workOf([documentAt('plan', { kind: 'writing', step: 'writing' })]))
    page.work.stop.mockImplementation(async () => {
      page.work.snapshot = workOf([documentAt('plan', stopped({ why: 'person' }))])
    })
    await page.click(page.button(tx('stopAll')))
    expect(page.work.stop).toHaveBeenCalledWith({ projectId: 'p1' })
    expect(document.activeElement).toBe(page.button(tx('resumeAll')))
  })

  it('offers another AI after a limit, and goes on only when the person says so', async () => {
    await page.show(workOf([madeAt('plan'), documentAt('budget', limit)]))
    expect(page.notice()).toContain('Claude subscription limit')
    expect(page.buttons(page.one('.work-notices'))).toEqual([
      tx('changeAi'),
      tx('giveUp'),
      tx('resumeAll'),
    ])
    await page.settle(60_000)
    expect(page.work.resume).not.toHaveBeenCalled()
    await page.click(page.button(tx('resumeAll')))
    expect(page.work.resume).toHaveBeenCalledWith({ projectId: 'p1' })
    await page.click(page.button(tx('changeAi')))
    expect(page.title()).toBe('Settings')
  })

  it('gives up, and takes that back', async () => {
    await page.show(workOf([documentAt('budget', limit)]))
    page.work.remove.mockImplementation(async () => {
      page.work.snapshot = workOf([], { dropped: 1 })
    })
    await page.click(page.button(tx('giveUp')))
    expect(page.work.remove).toHaveBeenCalledWith({ projectId: 'p1' })
    expect(page.notice()).toBe('1 document was taken off.')
    expect(document.activeElement).toBe(page.button(tx('undo')))
    await page.click(page.button(tx('undo')))
    expect(page.work.undoRemove).toHaveBeenCalledWith({ projectId: 'p1' })
  })

  it('says when main could not do it', async () => {
    await page.show(workOf([documentAt('plan', { kind: 'writing', step: 'writing' })]))
    page.work.stop.mockRejectedValueOnce(new Error('no'))
    await page.click(page.button(tx('stopAll')))
    expect(page.one('[role="alert"]').textContent).toBe("That didn't work. Try again.")
  })

  it('is not there without work', async () => {
    await page.show(workOf([madeAt('plan')], { progress: null }))
    expect(page.notice()).toBe('')
    expect(page.all('.work-notices .project-notice')).toHaveLength(0)
  })
})
