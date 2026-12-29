import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => (await import('./helpers/fake-editors')).electron)
vi.mock('../../docs/src/main/docs-main', async () => (await import('./helpers/fake-editors')).docs)
vi.mock(
  '../../sheets/src/main/sheets-main',
  async () => (await import('./helpers/fake-editors')).sheets,
)
vi.mock(
  '../../slides/src/main/slides-main',
  async () => (await import('./helpers/fake-editors')).slides,
)
vi.mock('../../pdf/src/main/pdf-main', async () => (await import('./helpers/fake-editors')).pdf)
vi.mock(
  '../../markdown/src/main/markdown-main',
  async () => (await import('./helpers/fake-editors')).markdown,
)
vi.mock('../../html/src/main/html-main', async () => (await import('./helpers/fake-editors')).html)
vi.mock(
  '../../mindmap/src/main/mindmap-main',
  async () => (await import('./helpers/fake-editors')).mindmap,
)
vi.mock('../../hwp/src/main/hwp-main', async () => (await import('./helpers/fake-editors')).hwp)
vi.mock('../../epub/src/main/epub-main', async () => (await import('./helpers/fake-editors')).epub)
vi.mock(
  '../../diagram/src/main/diagram-main',
  async () => (await import('./helpers/fake-editors')).diagram,
)
vi.mock(
  '../../whiteboard/src/main/whiteboard-main',
  async () => (await import('./helpers/fake-editors')).whiteboard,
)
vi.mock(
  '../../image/src/main/image-main',
  async () => (await import('./helpers/fake-editors')).image,
)
vi.mock(
  '../../voice/src/main/voice-main',
  async () => (await import('./helpers/fake-editors')).voice,
)
vi.mock(
  '../../video/src/main/video-main',
  async () => (await import('./helpers/fake-editors')).video,
)
vi.mock('../src/main/renderer-disposal', () => ({ releaseClosedRenderer: () => true }))

import { FakeShellWindow, world, type FakeContents } from './helpers/fake-editors'
import { REOPEN_GONE_TIMEOUT_MS, TabManager } from '../src/main/tab-manager'

/**
 * Opening a document's tab anew after the app replaced its file: the tab keeps
 * its id, place and pane, and the new editor starts only when every closed one
 * of that file is gone (PowerPoint would take the old deck from its memory).
 */

const DECK = '/work/deck.pptx'
const PLAN = '/work/plan.docx'

let shell: FakeShellWindow
let manager: TabManager
const closed = vi.fn()

beforeEach(() => {
  world.reset()
  closed.mockClear()
  shell = new FakeShellWindow()
  manager = new TabManager(
    shell as never,
    () => undefined,
    () => undefined,
  )
  manager.setClosedListener(closed)
})
afterEach(() => vi.useRealTimers())

const contentsOf = (id: string) =>
  manager.webContentsForTab(id) as unknown as FakeContents | undefined
const strip = () =>
  manager.list().map(({ id, kind, title, active }) => ({ id, kind, title, active }))
const madeFor = (path: string) => world.made.filter((made) => made.path === path)
const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('a tab that shows the file', () => {
  it('in front: closes the editor, then opens the file again in the same tab', async () => {
    manager.openMarkdownTab('/work/a.md')
    const id = manager.openSlidesTab(DECK)
    manager.openMarkdownTab('/work/b.md')
    manager.activateTab(id)
    const before = strip()
    const old = contentsOf(id)!

    await expect(manager.reopenFile(DECK)).resolves.toBe('ok')

    expect(old.closeCalls).toBe(1)
    expect(strip()).toEqual(before)
    const fresh = contentsOf(id)!
    expect(fresh.id).not.toBe(old.id)
    expect(madeFor(DECK)).toHaveLength(2)
    expect(madeFor(DECK)[1]!.view.visible).toBe(true)
    expect(shell.children).toHaveLength(3)
    expect(fresh.focusCalls).toBeGreaterThan(0)
    expect(closed).not.toHaveBeenCalled()
  })

  it('behind another: opens the file when it is shown again, not before', async () => {
    const id = manager.openHwpTab('/work/letter.hwp')
    const front = manager.openMarkdownTab('/work/b.md')
    await expect(manager.reopenFile('/work/letter.hwp')).resolves.toBe('ok')
    expect(manager.isTabUnloaded(id)).toBe(true)
    expect(madeFor('/work/letter.hwp')).toHaveLength(1)
    expect(manager.list().find((t) => t.active)?.id).toBe(front)
    manager.activateTab(id)
    expect(madeFor('/work/letter.hwp')).toHaveLength(2)
    expect(contentsOf(id)?.destroyed).toBe(false)
  })

  it('in one of two panes: both panes stay as they are', async () => {
    const a = manager.openPdfTab('/work/map.pdf')
    const b = manager.openSlidesTab(DECK)
    manager.beginSplit(a, b, 'side', 0.4, 'a')
    const before = manager.splitState()
    await expect(manager.reopenFile(DECK)).resolves.toBe('ok')
    expect(manager.splitState()).toEqual(before)
    expect(manager.list().find((t) => t.active)?.id).toBe(a)
    const fresh = madeFor(DECK)[1]!.view
    expect(fresh.visible).toBe(true)
    expect(fresh.bounds!.x).toBeGreaterThan(0)
    expect(fresh.webContents.focusCalls).toBe(0)
  })

  it('keeps the split when the window is resized before the new editor is there', async () => {
    world.holdClosing = true
    const a = manager.openPdfTab('/work/map.pdf')
    const b = manager.openSlidesTab(DECK)
    manager.beginSplit(a, b, 'side', 0.5, 'b')
    const reopening = manager.reopenFile(DECK)
    await settle()
    shell.emit('resize')
    await settle()
    expect(manager.splitState()).toMatchObject({ aTabId: a, bTabId: b })
    madeFor(DECK)[0]!.view.webContents.destroy()
    await expect(reopening).resolves.toBe('ok')
    expect(madeFor(DECK)[1]!.view.visible).toBe(true)
  })

  it('opens a workbook with its file queued and has it nudged', async () => {
    const onSheetsRecreated = vi.fn()
    manager.setOrphanRecoveryHooks({ onSheetsRecreated, fileExists: () => true })
    const id = manager.openSheetsTab('/work/budget.xlsx')
    await manager.reopenFile('/work/budget.xlsx')
    expect(madeFor('/work/budget.xlsx')).toHaveLength(2)
    expect(onSheetsRecreated).toHaveBeenCalledWith(contentsOf(id))
  })
})

describe('the same file twice', () => {
  it('opens no new editor while an old one of the file is still there', async () => {
    world.holdClosing = true
    const first = manager.openSlidesTab(DECK)
    const second = manager.openDuplicatePaneTab(first)!
    manager.beginSplit(first, second, 'side', 0.5, 'b')
    const [oldA, oldB] = madeFor(DECK).map((made) => made.view.webContents)
    const reopening = manager.reopenFile(DECK)
    await settle()
    expect([oldA!.closeCalls, oldB!.closeCalls]).toEqual([1, 1])
    oldA!.destroy()
    await settle()
    expect(madeFor(DECK)).toHaveLength(2)
    oldB!.destroy()
    await expect(reopening).resolves.toBe('ok')
    expect(madeFor(DECK).map((made) => made.aliveBefore)).toEqual([0, 1, 0, 1])
    expect(manager.splitState()).toMatchObject({ aTabId: first, bTabId: second })
    expect(
      madeFor(DECK)
        .slice(2)
        .every((made) => made.view.visible),
    ).toBe(true)
  })

  it('does not load a tab the person clicks while the old editors are closing', async () => {
    world.holdClosing = true
    const deck = manager.openSlidesTab(DECK)
    const front = manager.openMarkdownTab('/work/b.md')
    const reopening = manager.reopenFile(DECK)
    await settle()
    manager.activateTab(deck)
    expect(manager.list().find((t) => t.active)?.id).toBe(deck)
    expect(manager.findSlidesTabByPath(DECK)).toBe(deck)
    expect(madeFor(DECK)).toHaveLength(1)
    const loading = manager.ensureTabLoaded(deck)
    madeFor(DECK)[0]!.view.webContents.destroy()
    await expect(reopening).resolves.toBe('ok')
    expect(madeFor(DECK)).toHaveLength(2)
    madeFor(DECK)[1]!.view.webContents.emit('did-finish-load')
    await expect(loading).resolves.toMatchObject({ status: 'ready' })
    expect(manager.list().map((t) => t.id)).toEqual(['home', deck, front])
  })

  it('makes one new editor for two calls at once', async () => {
    const deck = manager.openSlidesTab(DECK)
    const both = await Promise.all([manager.reopenFile(DECK), manager.reopenFile(DECK)])
    expect(both).toEqual(['ok', 'ok'])
    expect(madeFor(DECK)).toHaveLength(2)
    expect(contentsOf(deck)?.destroyed).toBe(false)
  })

  it('leaves a tab alone that was closed meanwhile', async () => {
    world.holdClosing = true
    const deck = manager.openSlidesTab(DECK)
    const reopening = manager.reopenFile(DECK)
    await settle()
    await manager.closeTab(deck)
    madeFor(DECK)[0]!.view.webContents.destroy()
    await expect(reopening).resolves.toBe('ok')
    expect(manager.list().map((t) => t.id)).toEqual(['home'])
    expect(madeFor(DECK)).toHaveLength(1)
  })
})

describe('Word, whose closed page stays for good', () => {
  it('is not waited for', async () => {
    const id = manager.openDocsTab(PLAN)
    const old = contentsOf(id)!
    await expect(manager.reopenFile(PLAN)).resolves.toBe('ok')
    expect(old.destroyed).toBe(false)
    expect(old.closeCalls).toBe(0)
    expect(contentsOf(id)!.id).not.toBe(old.id)
  })
})

describe('when a tab must not be closed', () => {
  const untouched = async (path: string) => {
    const before = strip()
    const pages = world.made.map((made) => made.view.webContents)
    await expect(manager.reopenFile(path)).resolves.toBe('stuck')
    expect(strip()).toEqual(before)
    expect(pages.every((page) => page.closeCalls === 0)).toBe(true)
    expect(world.made).toHaveLength(pages.length)
  }

  it('unsaved changes in one of two tabs leave both open', async () => {
    const first = manager.openSlidesTab(DECK)
    const second = manager.openDuplicatePaneTab(first)!
    world.dirty.add(contentsOf(second)!.id)
    await untouched(DECK)
  })

  it('Word is asked, and what it answers counts', async () => {
    const id = manager.openDocsTab(PLAN)
    world.docsAnswer = async (asked) => asked === contentsOf(id)!.id
    await untouched(PLAN)
  })

  it('a memo being written keeps a Hangul document open', async () => {
    const id = manager.openHwpTab('/work/letter.hwp')
    world.memo.add(contentsOf(id)!.id)
    expect(manager.isFileHeld('/work/letter.hwp')).toBe(true)
    await untouched('/work/letter.hwp')
    world.memo.clear()
    expect(manager.isFileHeld('/work/letter.hwp')).toBe(false)
  })

  it('a question about closing keeps the document open', async () => {
    const id = manager.openDocsTab(PLAN)
    let answer = (_dirty: boolean): void => undefined
    world.docsAnswer = () => new Promise((resolve) => (answer = resolve))
    const closing = manager.closeTab(id)
    expect(manager.isFileHeld(PLAN)).toBe(true)
    await expect(manager.reopenFile(PLAN)).resolves.toBe('stuck')
    answer(false)
    await closing
  })

  it('looks again after Word answered', async () => {
    const first = manager.openDocsTab(PLAN)
    manager.openDocsTab(PLAN)
    let answer = (_dirty: boolean): void => undefined
    const asked = new Promise<boolean>((resolve) => (answer = resolve))
    world.docsAnswer = () => asked
    const reopening = manager.reopenFile(PLAN)
    await settle()
    // the person starts closing one of them while the other is still being asked
    world.docsAnswer = () => new Promise(() => undefined)
    void manager.closeTab(first)
    answer(false)
    await expect(reopening).resolves.toBe('stuck')
    expect(world.made).toHaveLength(2)
  })
})

describe('nothing to open', () => {
  it('says so for a file no tab shows, a tab not loaded yet and a file in no tab', async () => {
    manager.openSlidesTab('/work/other.pptx')
    const open = vi.fn()
    manager.addUnloadedTab({ kind: 'slides', filePath: DECK, opener: { open } })
    await expect(manager.reopenFile(DECK)).resolves.toBe('none')
    await expect(manager.reopenFile('/work/nowhere.pptx')).resolves.toBe('none')
    expect(open).not.toHaveBeenCalled()
  })

  it('names every page that shows a file', () => {
    const first = manager.openSlidesTab(DECK)
    const second = manager.openDuplicatePaneTab(first)!
    manager.openSlidesTab('/work/other.pptx')
    expect(manager.webContentsIdsShowing(DECK)).toEqual([
      contentsOf(first)!.id,
      contentsOf(second)!.id,
    ])
    expect(manager.webContentsIdsShowing(PLAN)).toEqual([])
  })
})

describe('an old editor that does not go', () => {
  it('stops waiting, opens the file and tells the caller', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    world.holdClosing = true
    manager.openSlidesTab(DECK)
    const reopening = manager.reopenFile(DECK)
    await settle()
    await vi.advanceTimersByTimeAsync(REOPEN_GONE_TIMEOUT_MS - 1)
    expect(madeFor(DECK)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(reopening).resolves.toBe('stuck')
    expect(madeFor(DECK)).toHaveLength(2)
    warn.mockRestore()
  })
})
