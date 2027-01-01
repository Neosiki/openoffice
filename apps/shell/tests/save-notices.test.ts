/** The lines above documents between the watcher, the tab manager and the shell's page */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SaveNoticesDeps } from '../src/main/save-notices'
import { SAVE_NOTICE_CHANNELS, type LineRect, type SaveNotice } from '../src/shared/save-notice-api'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
}))
vi.mock('electron', () => {
  const on = (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) =>
    void electron.handlers.set(channel, handler)
  return { ipcMain: { handle: on, on } }
})

const { SaveNotices } = await import('../src/main/save-notices')

const PAGE = 1
const EDITOR = 7
const notice = (number: number): SaveNotice => ({
  number,
  project: 'Spring workshop',
  values: [{ name: 'Date', kind: 'date', value: '2027-03-21' }],
  documents: 2,
  places: 3,
})
const RECT: LineRect = { left: 0, top: 40, width: 800, maxHeight: 280 }

let open: { tabId: string; notice: SaveNotice }[]
let heights: Map<string, number>
let inSight: Set<string>
let notices: InstanceType<typeof SaveNotices>
let tabs: NonNullable<ReturnType<SaveNoticesDeps['tabs']>>
const answer = vi.fn(async () => true)
const page = { id: PAGE, isDestroyed: () => false, send: vi.fn(), focus: vi.fn() }
const focusActiveView = vi.fn()

/** What the page asks or tells, from this window */
const ask = (channel: keyof typeof SAVE_NOTICE_CHANNELS, sender: number, ...args: unknown[]) =>
  electron.handlers.get(SAVE_NOTICE_CHANNELS[channel])!({ sender: { id: sender } }, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  open = []
  heights = new Map()
  inSight = new Set(['t1', 't2'])
  tabs = {
    setLineAbove: (id: string, height: number | null) => {
      if (height === null) heights.delete(id)
      else heights.set(id, height)
      notices.send()
    },
    linePlaces: () =>
      new Map([...heights.keys()].filter((id) => inSight.has(id)).map((id) => [id, RECT])),
    tabIdForWebContents: (id: number) => (id === EDITOR ? 't1' : undefined),
    focusActiveView,
  }
  notices = new SaveNotices({
    sources: () => [{ notices: () => open, answer }],
    tabs: () => tabs,
    page: () => page as never,
  })
  notices.registerIpc()
})

const show = (...all: [tabId: string, number: number][]) => {
  open = all.map(([tabId, number]) => ({ tabId, notice: notice(number) }))
  notices.update()
}

describe('a line', () => {
  it('is sent with its place, before and after the document made room', () => {
    show(['t1', 1])
    const line = { ...notice(1), ...RECT }
    expect(page.send.mock.calls).toEqual([[SAVE_NOTICE_CHANNELS.changed, [line]]])
    expect(heights).toEqual(new Map([['t1', 0]]))
    ask('measured', PAGE, 1, 40.4)
    expect(heights).toEqual(new Map([['t1', 41]]))
    // nothing the page draws is another thing
    expect(page.send).toHaveBeenCalledTimes(1)
    expect(ask('get', PAGE)).toEqual([line])
    show()
    expect(heights.size).toBe(0)
    expect(page.send).toHaveBeenLastCalledWith(SAVE_NOTICE_CHANNELS.changed, [])
  })

  it('is not sent for a tab out of sight', () => {
    inSight.delete('t2')
    show(['t2', 1])
    expect(page.send).not.toHaveBeenCalled()
    inSight.add('t2')
    notices.send()
    expect(page.send).toHaveBeenCalledTimes(1)
  })

  it('is answered by its number, from the shell’s page only', () => {
    show(['t1', 1])
    ask('answer', EDITOR, 1, 'align')
    ask('answer', PAGE, 1, 'write')
    ask('answer', PAGE, '1', 'align')
    expect(answer).not.toHaveBeenCalled()
    ask('answer', PAGE, 1, 'align')
    expect(answer).toHaveBeenCalledExactlyOnceWith(1, 'align')
    // the project's tab takes the keyboard itself
    expect(focusActiveView).not.toHaveBeenCalled()
    ask('answer', PAGE, 1, 'close')
    expect(focusActiveView).toHaveBeenCalledTimes(1)
  })

  it('takes no height that is none, and none from another window', () => {
    show(['t1', 1])
    for (const height of [NaN, -1, '40', Infinity]) ask('measured', PAGE, 1, height)
    ask('measured', EDITOR, 1, 40)
    ask('measured', PAGE, 9, 40)
    expect(heights).toEqual(new Map([['t1', 0]]))
    expect(ask('get', EDITOR)).toEqual([])
  })
})

describe('the key to the line', () => {
  const key = { type: 'keyDown', key: 'F6', control: true, meta: false, shift: false, alt: false }

  it('goes from the document to its line, and back without an answer', () => {
    expect(notices.takesKey(EDITOR, key)).toBe(false)
    show(['t2', 1])
    expect(notices.takesKey(EDITOR, key)).toBe(false)
    show(['t2', 1], ['t1', 2])
    expect(notices.takesKey(EDITOR, { ...key, control: false })).toBe(false)
    expect(notices.takesKey(EDITOR, { ...key, shift: true })).toBe(false)
    expect(page.focus).not.toHaveBeenCalled()
    expect(notices.takesKey(EDITOR, key)).toBe(true)
    expect(page.focus).toHaveBeenCalledTimes(1)
    expect(page.send).toHaveBeenLastCalledWith(SAVE_NOTICE_CHANNELS.focus, 2)
    ask('leave', PAGE)
    expect(focusActiveView).toHaveBeenCalledTimes(1)
  })
})

describe('two who have lines', () => {
  it('get one line for a tab, that of the first, and each its own answers', async () => {
    const ai = { notice: { number: -1, ai: 'changing' as const } }
    const [ofFirst, ofSecond] = [vi.fn(async () => true), vi.fn(async () => true)]
    let isFirst = true
    notices = new SaveNotices({
      sources: () => [
        { notices: () => (isFirst ? [{ tabId: 't1', notice: notice(1) }] : []), answer: ofFirst },
        {
          notices: () => [
            { tabId: 't1', ...ai },
            { tabId: 't2', notice: { ...ai.notice, number: -2 } },
          ],
          answer: ofSecond,
        },
      ],
      tabs: () => tabs,
      page: () => page as never,
    })
    notices.registerIpc()
    notices.update()
    const numbers = () => (ask('get', PAGE) as { number: number }[]).map(({ number }) => number)
    expect(numbers()).toEqual([1, -2])
    ask('answer', PAGE, -2, 'stop')
    expect(ofSecond).toHaveBeenCalledExactlyOnceWith(-2, 'stop')
    ask('answer', PAGE, 1, 'close')
    isFirst = false
    await vi.waitFor(() => expect(numbers()).toEqual([-1, -2]))
    expect(ofFirst).toHaveBeenCalledTimes(1)
  })
})
