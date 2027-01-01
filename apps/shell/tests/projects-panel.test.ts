/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ProjectChangedEvent,
  ProjectFolderApi,
  ProjectListItem,
} from '@genoffice/project-store'
import type { ProjectBundleApi } from '@genoffice/project-store/bundle-api'
import type { ProjectWorkApi, WorkCounts } from '@genoffice/project-store/work-api'
import { ProjectsPanel, type ProjectsPanelProps } from '../src/renderer/src/ProjectsPanel'
import { LocaleProvider } from '../src/renderer/src/locale'

/**
 * Home's list of projects against fake bridges: what a row offers, the numbers
 * the last alignments left, and that a project opens in its own tab.
 */

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let openWorkspace: ReturnType<typeof vi.fn>
let lastCounts: ReturnType<typeof vi.fn>

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  openWorkspace = vi.fn(async () => ({ status: 'ok' }))
  lastCounts = vi.fn(async () => ({}))
  // nothing else of the bundle bridge is there: home may not read a document
  window.projectBundleApi = {
    openWorkspace,
    lastCounts,
    onChanged: () => () => undefined,
  } as unknown as ProjectBundleApi
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.projectBundleApi
  delete window.projectWorkApi
})

function item(patch: Partial<ProjectListItem> & Pick<ProjectListItem, 'id' | 'name'>) {
  return {
    path: `D:\\work\\${patch.name}`,
    pinned: false,
    lastUsedAt: '2026-10-01T00:00:00.000Z',
    missing: false,
    unwritable: false,
    syncFolder: false,
    ...patch,
  } satisfies ProjectListItem
}

const PROJECTS: ProjectListItem[] = [
  item({ id: 'old', name: 'Old report', lastUsedAt: '2026-09-01T00:00:00.000Z' }),
  item({ id: 'pin-b', name: 'Budget', pinned: true }),
  item({ id: 'new', name: 'New plan', lastUsedAt: '2026-10-20T00:00:00.000Z' }),
  item({ id: 'pin-a', name: 'Annual', pinned: true }),
]

function fakeBridge() {
  const changeListeners: Array<(event: ProjectChangedEvent) => void> = []
  const bridge = {
    listProjects: vi.fn(async () => PROJECTS),
    addFolder: vi.fn(async () => ({ status: 'cancelled', stage: 'dialog' })),
    getDefaultParentFolder: vi.fn(async () => 'C:\\Users\\me\\Documents\\IeumOffice'),
    createProject: vi.fn(async ({ name }: { name: string }) => ({
      status: 'created',
      project: item({ id: 'made', name }),
    })),
    removeFromList: vi.fn(async () => undefined),
    setPinned: vi.fn(async () => undefined),
    relocateProject: vi.fn(async () => ({ status: 'cancelled', stage: 'dialog' })),
    openInFileManager: vi.fn(async () => undefined),
    onProjectChanged: vi.fn((listener: (event: ProjectChangedEvent) => void) => {
      changeListeners.push(listener)
      return () => {
        changeListeners.splice(changeListeners.indexOf(listener), 1)
      }
    }),
  }
  /** main says a window of the app wrote part of a project */
  const announce = async (event: ProjectChangedEvent): Promise<void> => {
    await act(async () => {
      for (const listener of [...changeListeners]) listener(event)
    })
    await flush()
  }
  return { bridge, api: bridge as unknown as ProjectFolderApi, announce }
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
  })
}

async function render(props: Partial<ProjectsPanelProps> & { bridge: ProjectFolderApi }) {
  await act(async () => {
    root.render(
      createElement(LocaleProvider, {
        initial: 'en',
        children: createElement(ProjectsPanel, props),
      }),
    )
  })
  await flush()
}

function buttons(): HTMLButtonElement[] {
  return [...host.querySelectorAll('button')]
}

function buttonNamed(name: string, within: ParentNode = host): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  )
  if (!found) {
    throw new Error(
      `no button "${name}" among: ${buttons()
        .map((b) => b.getAttribute('aria-label') ?? b.textContent)
        .join(' | ')}`,
    )
  }
  return found
}

async function click(button: HTMLElement): Promise<void> {
  await act(async () => button.click())
  await flush()
}

/** Set a controlled input's value the way React notices */
async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!
  await act(async () => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function rowOf(attr: string, value: string): HTMLElement {
  const row = [...host.querySelectorAll<HTMLElement>(`[${attr}]`)].find(
    (el) => el.getAttribute(attr) === value,
  )
  if (!row) throw new Error(`no row ${attr}=${value}`)
  return row
}

async function openProject(name: string): Promise<void> {
  const main = [...host.querySelectorAll<HTMLButtonElement>('.projects-row-main')].find((b) =>
    b.textContent?.includes(name),
  )
  if (!main) throw new Error(`no project row ${name}`)
  await click(main)
}

describe('project list', () => {
  it('shows pinned projects first in name order, then the rest by last use', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api })
    const names = [...host.querySelectorAll('.projects-row-name')].map((n) => n.textContent)
    expect(names).toEqual(['Annual', 'Budget', 'New plan', 'Old report'])
    const groups = [...host.querySelectorAll('.projects-group-title')].map((n) => n.textContent)
    expect(groups).toEqual(['Pinned', 'Recent'])
  })

  it('offers pin, open folder and remove as buttons on every row (keyboard reachable)', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    const row = rowOf('data-project-id', 'new')
    const actions = [...row.querySelectorAll('.projects-row-actions button')]
    expect(actions.length).toBe(3)
    for (const action of actions) expect((action as HTMLButtonElement).tabIndex).toBe(0)

    await click(buttonNamed('Pin: New plan', row))
    expect(bridge.setPinned).toHaveBeenCalledWith({ projectId: 'new', pinned: true })
    await click(buttonNamed('Unpin: Annual', rowOf('data-project-id', 'pin-a')))
    expect(bridge.setPinned).toHaveBeenCalledWith({ projectId: 'pin-a', pinned: false })
    await click(buttonNamed('Open in File Explorer: New plan', rowOf('data-project-id', 'new')))
    expect(bridge.openInFileManager).toHaveBeenCalledWith({ projectId: 'new' })
    await click(buttonNamed('Remove from list: New plan', rowOf('data-project-id', 'new')))
    expect(bridge.removeFromList).toHaveBeenCalledWith({ projectId: 'new' })
  })

  it('creates a project under the default folder or somewhere else, then opens it', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    await click(buttonNamed('New project'))
    const input = host.querySelector<HTMLInputElement>('.projects-create input')!
    await type(input, '  Thesis  ')
    expect(host.querySelector('.projects-location')?.textContent).toContain(
      'C:\\Users\\me\\Documents\\IeumOffice\\Thesis',
    )
    await click(buttonNamed('Create somewhere else…'))
    expect(bridge.createProject).toHaveBeenLastCalledWith({ name: 'Thesis', otherPlace: true })
    // the created project opens at once, in its tab; the list is as it was
    expect(openWorkspace).toHaveBeenLastCalledWith({ projectId: 'made' })
    expect(host.querySelector('.projects-create')).toBeNull()

    await click(buttonNamed('New project'))
    await type(host.querySelector<HTMLInputElement>('.projects-create input')!, 'Thesis')
    await click(buttonNamed('Create'))
    expect(bridge.createProject).toHaveBeenLastCalledWith({ name: 'Thesis' })
  })

  it('says why a folder was refused', async () => {
    const { bridge, api } = fakeBridge()
    bridge.addFolder.mockResolvedValue({ status: 'refused', reason: 'user-home' })
    await render({ bridge: api })
    await click(buttonNamed('Use an existing folder'))
    expect(bridge.addFolder).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('user folder')
  })

  it('offers to choose a missing folder again instead of opening it', async () => {
    const { bridge, api } = fakeBridge()
    bridge.listProjects.mockResolvedValue([item({ id: 'gone', name: 'Gone', missing: true })])
    await render({ bridge: api })
    await openProject('Gone')
    expect(bridge.relocateProject).toHaveBeenCalledWith({ projectId: 'gone' })
    expect(openWorkspace).not.toHaveBeenCalled()
  })

  it('opens a project in its tab, and says when that did not work', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api })
    await openProject('New plan')
    expect(openWorkspace).toHaveBeenCalledWith({ projectId: 'new' })
    expect(host.querySelector('[role="alert"]')).toBeNull()
    openWorkspace.mockResolvedValueOnce({ status: 'missing' })
    await openProject('New plan')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('did not work')
  })

  it('opens an added folder too; one that was listed says so, a sync folder what that means', async () => {
    const { bridge, api } = fakeBridge()
    const added = (identity: string, notices: unknown[]) =>
      ({
        status: 'added',
        project: item({ id: 'old', name: 'Old report' }),
        identity,
        notices,
      }) as never
    bridge.addFolder.mockResolvedValueOnce(added('existing', []))
    await render({ bridge: api })
    await click(buttonNamed('Use an existing folder'))
    expect(openWorkspace).toHaveBeenCalledWith({ projectId: 'old' })
    expect(host.querySelector('.projects-note')?.textContent).toBe(
      'This project is already in the list',
    )
    bridge.addFolder.mockResolvedValueOnce(added('new', [{ kind: 'sync-folder' }]))
    await click(buttonNamed('Use an existing folder'))
    expect(host.querySelector('.projects-note')?.textContent).toContain('sync folder')
  })

  it('follows a change made in another window', async () => {
    const { bridge, api, announce } = fakeBridge()
    await render({ bridge: api })
    bridge.listProjects.mockResolvedValue([item({ id: 'new', name: 'Renamed' })])
    await announce({ projectId: 'new', part: 'settings' })
    expect(host.querySelector('.projects-row-name')?.textContent).toBe('Renamed')
  })
})

describe('what the last alignments left', () => {
  const count = (id: string) =>
    rowOf('data-project-id', id).querySelector('.projects-row-count')?.textContent

  it('stands on the row, and nothing does when both are 0 or nothing was counted', async () => {
    lastCounts.mockResolvedValue({
      new: { old: 5, unconfirmed: 3 },
      old: { old: 0, unconfirmed: 1 },
      'pin-a': { old: 0, unconfirmed: 0 },
    })
    const { api } = fakeBridge()
    await render({ bridge: api })
    expect(count('new')).toBe('5 old places · 3 documents to check')
    expect(count('old')).toBe('1 document to check')
    expect(count('pin-a')).toBeUndefined()
    expect(count('pin-b')).toBeUndefined()
  })

  it('is asked again when home comes back to the front', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api })
    await render({ bridge: api, active: false })
    lastCounts.mockResolvedValue({ new: { old: 1, unconfirmed: 0 } })
    expect(count('new')).toBeUndefined()
    await render({ bridge: api, active: true })
    expect(count('new')).toBe('1 old place')
  })
})

describe('the work handed to the AI', () => {
  const count = (id: string) =>
    rowOf('data-project-id', id).querySelector('.projects-row-count')?.textContent
  const none: WorkCounts = { asking: 0, stopped: 0, writing: 0, made: 0 }
  let work: Record<string, WorkCounts>
  let changed: () => void

  beforeEach(() => {
    lastCounts.mockResolvedValue({ new: { old: 5, unconfirmed: 3 } })
    work = {
      new: { asking: 1, stopped: 2, made: 3, writing: 2 },
      old: { ...none, writing: 1 },
      'pin-a': none,
    }
    window.projectWorkApi = {
      counts: vi.fn(async () => work),
      onChanged: (listener: () => void) => {
        changed = listener
        return () => undefined
      },
    } as unknown as ProjectWorkApi
  })

  it('stands before what the documents left, without what is 0', async () => {
    await render({ bridge: fakeBridge().api })
    expect(count('new')).toBe(
      '1 question · 2 stopped · 3 new documents · 5 old places · 3 documents to check · 2 in progress',
    )
    expect(count('old')).toBe('1 in progress')
    expect(count('pin-a')).toBeUndefined()
  })

  it('follows the work while home is in front', async () => {
    await render({ bridge: fakeBridge().api })
    work = { old: { ...none, asking: 2 } }
    await act(async () => changed())
    await flush()
    expect(count('old')).toBe('2 questions')
    expect(count('new')).toBe('5 old places · 3 documents to check')
  })

  it('leaves the line as it was when main does not answer', async () => {
    window.projectWorkApi!.counts = vi.fn(async () => {
      throw new Error('no handler')
    })
    await render({ bridge: fakeBridge().api })
    expect(count('new')).toBe('5 old places · 3 documents to check')
  })
})
