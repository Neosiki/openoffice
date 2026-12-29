import { beforeEach, describe, expect, it, vi } from 'vitest'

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

import { FakeShellWindow, FakeView, world, type FakeContents } from './helpers/fake-editors'
import { projectTabOpener, projectViewUrl, TabManager } from '../src/main/tab-manager'
import { tabMenuTemplate, type TabMenuActions } from '../src/main/tab-menu'
import { runTabDocumentAction, type TabDocumentActionDeps } from '../src/main/tab-document-actions'

/** A project's tab in the strip: one per project, beside documents but never a document */

let shell: FakeShellWindow
let manager: TabManager
let menus: string[]
const closed = vi.fn()

beforeEach(() => {
  world.reset()
  closed.mockClear()
  menus = []
  shell = new FakeShellWindow()
  manager = new TabManager(
    shell as never,
    () => undefined,
    (kind) => menus.push(kind),
    (kind) => (kind === 'project' ? 'Project' : 'Untitled'),
  )
  manager.setClosedListener(closed)
})

const tab = (id: string) => manager.list().find((t) => t.id === id)
const contentsOf = (id: string) => manager.webContentsForTab(id) as unknown as FakeContents

describe('opening', () => {
  it('shows the shell page of that project under the project’s name', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(tab(id)).toEqual({
      id,
      kind: 'project',
      title: 'Sports day',
      closable: true,
      active: true,
      projectId: 'p1',
    })
    const url = new URL(contentsOf(id).loads[0]!)
    expect(url.searchParams.get('mode')).toBe('project')
    expect(url.searchParams.get('project')).toBe('p1')
    expect(contentsOf(id).loads[0]).toBe(projectViewUrl('p1'))
    expect(menus.at(-1)).toBe('project')
  })

  it('goes back to the tab a project already has, and gives another project its own', () => {
    const first = manager.openProjectTab('p1', 'Sports day')
    const other = manager.openProjectTab('p2', 'Trip')
    expect(manager.openProjectTab('p1', 'Sports day')).toBe(first)
    expect(other).not.toBe(first)
    expect(manager.list()).toHaveLength(3)
    expect(tab(first)?.active).toBe(true)
  })

  it('takes a new name, in the tab of that project only', () => {
    const first = manager.openProjectTab('p1', 'Sports day')
    const other = manager.openProjectTab('p2', 'Trip')
    manager.setProjectTitle('p1', 'Spring sports day')
    expect(tab(first)?.title).toBe('Spring sports day')
    expect(tab(other)?.title).toBe('Trip')
  })

  it('tells main which project a page shows', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(manager.describeWebContents(contentsOf(id).id)).toEqual({
      kind: 'project',
      title: 'Sports day',
      projectId: 'p1',
    })
  })
})

describe('the mark for something to look at', () => {
  it('is on the tab of that project only, until it is taken off', () => {
    const first = manager.openProjectTab('p1', 'Sports day')
    const other = manager.openProjectTab('p2', 'Trip')
    manager.markProject('p1', true)
    manager.markProject('no tab', true)
    expect([tab(first)?.marked, tab(other)?.marked]).toEqual([true, undefined])
    manager.markProject('p1', false)
    expect(tab(first)).not.toHaveProperty('marked')
  })

  it('tells the strip only of a change', () => {
    const changed = vi.fn()
    manager = new TabManager(shell as never, changed, () => undefined)
    manager.openProjectTab('p1', 'Sports day')
    changed.mockClear()
    manager.markProject('p1', false)
    manager.markProject('p1', true)
    manager.markProject('p1', true)
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('knows which projects are on the screen', () => {
    manager.openProjectTab('p1', 'Sports day')
    manager.openProjectTab('p2', 'Trip')
    expect(manager.shownProjects()).toEqual(['p2'])
    manager.openHomeTab()
    expect(manager.shownProjects()).toEqual([])
  })
})

describe('closing', () => {
  it('closes without a question and is not a closed document', async () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    const contents = contentsOf(id)
    await manager.closeTab(id)
    expect(tab(id)).toBeUndefined()
    expect(contents.closeCalls).toBe(1)
    expect(closed).not.toHaveBeenCalled()
  })

  it('makes its page again when the page died, instead of dropping the tab', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    manager.openDocsTab('/work/plan.docx')
    contentsOf(id).destroy()
    manager.activateTab(id)
    expect(tab(id)?.active).toBe(true)
    expect(new URL(contentsOf(id).loads[0]!).searchParams.get('project')).toBe('p1')
  })
})

describe('it is not a document', () => {
  it('is never moved into a window of its own', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(manager.canDetachTab(id)).toBe(false)
    expect(manager.detachTab(id)).toBeNull()
    expect(tab(id)?.active).toBe(true)
  })

  it('is not listed as an open document, nor is the manual', async () => {
    manager.openProjectTab('p1', 'Sports day')
    manager.openHelpTab()
    const docs = manager.openDocsTab('/work/plan.docx')
    expect((await manager.openDocuments()).map((doc) => doc.id)).toEqual([docs])
    expect(manager.openFilePaths()).toEqual(['/work/plan.docx'])
  })

  it('is no answer for a caller that wants a document', async () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(await manager.ensureTabLoaded(id)).toEqual({ status: 'missing' })
  })

  it('cannot be duplicated, saved or printed', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(manager.openDuplicatePaneTab(id)).toBeNull()
    const activateTab = vi.fn()
    for (const action of ['save', 'saveAs', 'print'] as const) {
      runTabDocumentAction(
        {
          tabs: {
            list: () => manager.list(),
            activateTab,
            canDetachTab: () => true,
            webContentsForTab: (tabId: string) => manager.webContentsForTab(tabId),
          },
        } as unknown as TabDocumentActionDeps,
        id,
        action,
      )
    }
    expect(activateTab).not.toHaveBeenCalled()
    expect(contentsOf(id).sent).toEqual([])
  })

  it('has only the strip’s own entries in its menu', () => {
    manager.openDocsTab('/work/plan.docx')
    const id = manager.openProjectTab('p1', 'Sports day')
    const items = tabMenuTemplate({
      tab: tab(id)!,
      tabs: manager.list(),
      canDetach: manager.canDetachTab(id),
      fileExists: false,
      canReopen: false,
      tm: (key) => key,
      actions: {} as TabMenuActions,
    })
    const on = items.filter((item) => item.id && item.enabled !== false).map((item) => item.id)
    expect(on).toEqual(['moveLeft', 'close', 'closeOthers', 'closeAll'])
  })
})

describe('beside a document', () => {
  it('takes a pane next to the document that was in front', () => {
    const doc = manager.openDocsTab('/work/plan.docx')
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(manager.canSplitTab(id)).toBe(true)
    manager.splitWith(id, { kind: 'create', orientation: 'side' })
    expect(manager.splitState()).toMatchObject({ aTabId: doc, bTabId: id, focus: 'b' })
  })

  it('is what a document is put beside when the project was in front', () => {
    const doc = manager.openMindmapTab('/work/plan.xmind')
    const id = manager.openProjectTab('p1', 'Sports day')
    manager.splitWith(doc, { kind: 'create', orientation: 'side' })
    expect(manager.splitState()).toMatchObject({ aTabId: id, bTabId: doc })
  })

  it('offers no split while there is nothing to stand beside', () => {
    const id = manager.openProjectTab('p1', 'Sports day')
    expect(manager.canSplitTab(id)).toBe(false)
    expect(manager.canSplitTab('home')).toBe(false)
    expect(manager.canSplitTab(manager.openHelpTab())).toBe(false)
    expect(manager.canSplitTab(manager.openDocsTab('/work/plan.docx'))).toBe(true)
  })
})

describe('the session', () => {
  it('reports the tab for the next launch by its project', () => {
    const doc = manager.openDocsTab('/work/plan.docx')
    const id = manager.openProjectTab('p1', 'Sports day')
    manager.openHelpTab()
    expect(manager.sessionTabs().tabs).toEqual([
      { id: doc, kind: 'docs', title: 'plan.docx', filePath: '/work/plan.docx' },
      { id, kind: 'project', title: 'Sports day', projectId: 'p1' },
    ])
  })

  it('brings the tab back without a page until it is shown, and as the project’s one tab', () => {
    const [id] = manager.hydrateSession({
      tabs: [{ kind: 'project', projectId: 'p1', opener: projectTabOpener('p1') }],
    })
    expect(tab(id!)).toMatchObject({ kind: 'project', title: 'Project', projectId: 'p1' })
    expect(manager.webContentsForTab(id!)).toBeUndefined()
    expect(manager.openProjectTab('p1', 'Sports day')).toBe(id)
    expect(new URL(contentsOf(id!).loads[0]!).searchParams.get('project')).toBe('p1')
  })

  it('rebuilds a split of a project and a document', () => {
    const [project, doc] = manager.hydrateSession({
      tabs: [
        { kind: 'project', projectId: 'p1', opener: projectTabOpener('p1') },
        {
          kind: 'docs',
          filePath: '/work/plan.docx',
          opener: { open: () => ({ view: new FakeView() as never }) },
        },
      ],
      split: { a: 0, b: 1, orientation: 'side', ratio: 0.5, focus: 'b' },
    })
    expect(manager.splitState()).toMatchObject({ aTabId: project, bTabId: doc })
  })
})
