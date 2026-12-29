/**
 * @vitest-environment jsdom
 */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type { AiSettings } from '@genoffice/ai-provider'
import type { AgentStreamRequest, AgentTransport } from '@genoffice/agent-core'
import type {
  ProjectChangedEvent,
  ProjectChatListItem,
  ProjectDetail,
  ProjectFileEntry,
  ProjectFolderApi,
  ProjectListItem,
} from '@genoffice/project-store'
import type { ProjectAi } from '../src/renderer/src/project/project-ai'
import {
  ProjectSettings,
  type ProjectSettingsProps,
} from '../src/renderer/src/project/ProjectSettings'
import type { ProjectView } from '../src/renderer/src/project/views'
import { LocaleProvider } from '../src/renderer/src/locale'
import { workOf } from './helpers/fake-project-work'

/**
 * A project's settings in its own tab (spec 5.12) against a fake project folder
 * bridge: every button calls the bridge method the spec names, with the
 * project's id, and no draft is lost or written over a change made elsewhere.
 */

const ai = vi.hoisted(() => ({ now: null as unknown }))
vi.mock('../src/renderer/src/project/project-ai', () => ({ useProjectAi: () => ai.now }))

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
  delete window.projectFolderApi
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

function detailOf(project: ProjectListItem, patch: Partial<ProjectDetail> = {}): ProjectDetail {
  return {
    project,
    trust: 'use',
    settings: { memoryEnabled: true, readAgentsFiles: true },
    instructions: 'Write formally.',
    agents: null,
    claude: null,
    memory:
      '<!-- memory -->\n- The deadline is Friday. (2026-10-20)\n- Use bullets. (2026-10-02)\n',
    memoryEntries: ['The deadline is Friday. (2026-10-20)', 'Use bullets. (2026-10-02)'],
    memoryChars: 80,
    memoryConflictCopies: [],
    ...patch,
  }
}

const FILES: ProjectFileEntry[] = [
  { relPath: 'plan.docx', ext: 'docx', sizeBytes: 20480, mtimeMs: 2, cloudOnly: false },
  { relPath: 'cloud/notes.pdf', ext: 'pdf', sizeBytes: 4096, mtimeMs: 1, cloudOnly: true },
]

const IGNORED: ProjectFileEntry[] = [
  { relPath: 'secret.xlsx', ext: 'xlsx', sizeBytes: 1024, mtimeMs: 3, cloudOnly: false },
]

const CHATS: ProjectChatListItem[] = [
  {
    id: 'c1',
    title: 'Plan review',
    updatedAt: '2026-10-29T10:00:00.000Z',
    lastEditor: 'docs',
    foreign: false,
  },
  {
    id: 'c2',
    title: 'Asked at home',
    updatedAt: '2026-10-28T10:00:00.000Z',
    lastEditor: 'home',
    foreign: true,
  },
]

type FakeBridge = { [K in keyof ProjectFolderApi]: ReturnType<typeof vi.fn> }

function fakeBridge(
  detail: (id: string) => ProjectDetail = (id) =>
    detailOf(PROJECTS.find((p) => p.id === id) ?? PROJECTS[0]!),
) {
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
    renameProject: vi.fn(async () => ({ status: 'ok' })),
    relocateProject: vi.fn(async () => ({ status: 'cancelled', stage: 'dialog' })),
    openInFileManager: vi.fn(async () => undefined),
    retryUnwritable: vi.fn(async () => ({ status: 'ok' })),
    getSelection: vi.fn(),
    setSelection: vi.fn(),
    adoptFolderHint: vi.fn(),
    readContext: vi.fn(),
    openScope: vi.fn(async () => 'scope-1'),
    closeScope: vi.fn(async () => undefined),
    listFiles: vi.fn(async () => ({ files: FILES, total: FILES.length })),
    search: vi.fn(),
    read: vi.fn(),
    remember: vi.fn(),
    editMemory: vi.fn(async ({ change }: { change: unknown }) => ({ status: 'ok', change })),
    saveMemory: vi.fn(async () => ({ status: 'ok' })),
    applyMemoryConsolidation: vi.fn(async () => ({
      status: 'ok',
      before: 2,
      after: 1,
      backupName: 'memory.20261030-101500.bak.md',
    })),
    undoMemoryConsolidation: vi.fn(async () => ({ status: 'ok', entries: 2 })),
    listChats: vi.fn(async () => ({ chats: CHATS, legacy: null })),
    newChat: vi.fn(),
    openChat: vi.fn(),
    appendChat: vi.fn(),
    renameChat: vi.fn(async () => ({ status: 'ok' })),
    deleteChat: vi.fn(async () => ({ status: 'ok' })),
    attachDocument: vi.fn(),
    openDocumentChat: vi.fn(async () => undefined),
    onChatMessageAppended: vi.fn(() => () => undefined),
    onOpenChat: vi.fn(() => () => undefined),
    getProjectDetail: vi.fn(async ({ projectId }: { projectId: string }) => detail(projectId)),
    getSettings: vi.fn(),
    setSettings: vi.fn(async ({ settings }: { settings: object }) => ({
      memoryEnabled: true,
      readAgentsFiles: true,
      ...settings,
    })),
    decideTrust: vi.fn(async () => ({ status: 'ok', trust: 'use' })),
    saveInstructions: vi.fn(async () => ({ status: 'ok' })),
    addIgnore: vi.fn(async () => ({ status: 'ok' })),
    removeIgnore: vi.fn(async () => ({ status: 'ok' })),
    listIgnoredFiles: vi.fn(async () => IGNORED),
    openProjectScreen: vi.fn(),
    onOpenProjectScreen: vi.fn(() => () => undefined),
    onProjectChanged: vi.fn((listener: (event: ProjectChangedEvent) => void) => {
      changeListeners.push(listener)
      return () => {
        changeListeners.splice(changeListeners.indexOf(listener), 1)
      }
    }),
  } satisfies FakeBridge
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

interface Shown extends Pick<
  ProjectSettingsProps,
  'readSettings' | 'createTransport' | 'consolidate'
> {
  bridge: ProjectFolderApi
  project?: ProjectListItem
  section?: ProjectSettingsProps['section']
  work?: ProjectSettingsProps['work']
  ai?: Partial<ProjectAi>
}

const WORK: ProjectSettingsProps['work'] = {
  snapshot: workOf([]),
  isRead: true,
  reload: async () => undefined,
  changeSettings: async () => true,
}

/** main's "show this section" while the settings are open */
let ask: (section: ProjectSettingsProps['section']) => Promise<void>
/** another view takes the place of the settings, or they come back */
let cover: (covered: boolean) => Promise<void>
let openPath: ReturnType<typeof vi.fn>
const onBack = vi.fn()

async function render({
  bridge,
  project,
  section = 'instructions',
  work = WORK,
  ai: patch,
  ...seams
}: Shown) {
  window.projectFolderApi = bridge
  openPath = vi.fn(async () => undefined)
  window.aiOffice = { openPath } as unknown as typeof window.aiOffice
  const now = {
    connection: { statuses: {} },
    settings: null,
    noticeDue: false,
    askNotice: vi.fn(),
    openSettings: vi.fn(),
    ...patch,
  }
  ai.now = now
  function Frame() {
    const [view, setView] = useState<ProjectView>({ kind: 'settings', section })
    const [active, setActive] = useState(true)
    cover = async (covered) => {
      await act(async () => setActive(!covered))
      await flush()
    }
    ask = async (next) => {
      await act(async () => setView({ kind: 'settings', section: next }))
      await flush()
    }
    return createElement(ProjectSettings, {
      ...seams,
      project: project ?? PROJECTS[2]!,
      work,
      section: (view.kind === 'settings' && view.section) || 'general',
      active,
      request: view,
      onBack,
      onShow: setView,
    })
  }
  await act(async () => {
    root.render(createElement(LocaleProvider, { initial: 'en', children: createElement(Frame) }))
  })
  await flush()
  return now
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

async function openTab(name: string): Promise<void> {
  const tab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (b) => b.textContent === name,
  )
  if (!tab) throw new Error(`no tab ${name}`)
  await click(tab)
}

function switchNamed(name: string): HTMLInputElement {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent?.includes(name))
  return label!.querySelector('input')!
}

function selectedTab(): string | null | undefined {
  return host.querySelector('[role="tab"][aria-selected="true"]')?.textContent
}

describe('project header', () => {
  it('renames in project.json only, through renameProject', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api, section: 'general' })
    const name = host.querySelector<HTMLInputElement>('.settings-field input')!
    expect(name.value).toBe('New plan')
    await type(name, 'Spring plan')
    await click(buttonNamed('Save name'))
    expect(bridge.renameProject).toHaveBeenCalledWith({ projectId: 'new', name: 'Spring plan' })
  })

  it('offers "Use instructions too" when used without them, and retry when unwritable', async () => {
    const { bridge, api } = fakeBridge((id) =>
      detailOf(item({ id, name: 'Shared', unwritable: true }), { trust: 'without' }),
    )
    await render({ bridge: api, section: 'general', project: item({ id: 'sh', name: 'Shared' }) })
    expect(host.querySelector('.settings-trust [role="status"]')?.textContent).toBe(
      'Status: using without instructions',
    )
    await click(buttonNamed('Use instructions too'))
    expect(bridge.decideTrust).toHaveBeenCalledWith({ projectId: 'sh', decision: 'use' })
    await click(buttonNamed('Try again'))
    expect(bridge.retryUnwritable).toHaveBeenCalledWith({ projectId: 'sh' })
    await click(buttonNamed('Open in File Explorer'))
    expect(bridge.openInFileManager).toHaveBeenCalledWith({ projectId: 'sh' })
  })
})

describe('instructions', () => {
  it('saves the edited text and switches the root AGENTS.md / CLAUDE.md reading', async () => {
    const { bridge, api } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), { agents: '# Agents rules', claude: null }),
    )
    await render({ bridge: api })
    expect(selectedTab()).toBe('Instructions')
    const text = host.querySelector<HTMLTextAreaElement>('.settings-text')!
    expect(text.value).toBe('Write formally.')
    await type(text, 'Write formally. Use metric units.')
    await click(buttonNamed('Save'))
    expect(bridge.saveInstructions).toHaveBeenCalledWith({
      projectId: 'new',
      text: 'Write formally. Use metric units.',
    })
    expect(host.textContent).toContain('# Agents rules')
    await openTab('General')
    const toggle = switchNamed('Also read AGENTS.md')
    expect(toggle.checked).toBe(true)
    await click(toggle)
    expect(bridge.setSettings).toHaveBeenCalledWith({
      projectId: 'new',
      settings: { readAgentsFiles: false },
    })
  })
})

describe('memory', () => {
  it('deletes one entry as the person, saves an edit of all, and switches memory off', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    await openTab('Memory')
    expect(host.textContent).toContain('2 entries · 80 characters')
    await click(buttonNamed('Delete this memory: Use bullets. (2026-10-02)'))
    expect(bridge.editMemory).toHaveBeenCalledWith({
      projectId: 'new',
      change: { op: 'remove', text: 'Use bullets. (2026-10-02)' },
    })

    await click(buttonNamed('Edit all'))
    const all = host.querySelector<HTMLTextAreaElement>('.settings-text')!
    await type(all, '- Only this. (2026-10-30)\n')
    await click(buttonNamed('Save'))
    expect(bridge.saveMemory).toHaveBeenCalledWith({
      projectId: 'new',
      text: '- Only this. (2026-10-30)\n',
    })

    await openTab('General')
    await click(switchNamed('Keep memory'))
    expect(bridge.setSettings).toHaveBeenCalledWith({
      projectId: 'new',
      settings: { memoryEnabled: false },
    })
  })

  it('shows sync conflict copies', async () => {
    const { api } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), {
        memoryConflictCopies: ['memory-DESKTOP-1.md'],
      }),
    )
    await render({ bridge: api })
    await openTab('Memory')
    expect(host.textContent).toContain('There are sync conflict copies: memory-DESKTOP-1.md')
  })

  it('tidies up through the transport only on the click, then undoes it', async () => {
    const { bridge, api } = fakeBridge()
    const settings: AiSettings = { ...defaultAiSettings(), subscriptionNoticeSeen: true }
    const requests: AgentStreamRequest[] = []
    const transport: AgentTransport = {
      stream: vi.fn((request: AgentStreamRequest, cb) => {
        requests.push(request)
        queueMicrotask(() => {
          cb.onDelta('- The deadline is Friday. (2026-10-20)')
          cb.onDone()
        })
        return { cancel: () => undefined }
      }),
    }
    await render({
      bridge: api,
      ai: {
        settings,
        connection: {
          statuses: {
            'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
          },
        } as unknown as ProjectAi['connection'],
      },
      readSettings: async () => settings,
      createTransport: () => transport,
    })
    await openTab('Memory')
    expect(transport.stream).not.toHaveBeenCalled()
    await click(buttonNamed('Tidy up'))
    await flush()
    expect(transport.stream).toHaveBeenCalledTimes(1)
    expect(requests[0]?.tools ?? []).toEqual([])
    expect(bridge.applyMemoryConsolidation).toHaveBeenCalledWith({
      projectId: 'new',
      entries: ['The deadline is Friday. (2026-10-20)'],
    })
    expect(host.textContent).toContain('(2 → 1')
    await click(buttonNamed('Undo'))
    expect(bridge.undoMemoryConsolidation).toHaveBeenCalledWith({
      projectId: 'new',
      backupName: 'memory.20261030-101500.bak.md',
    })
    expect(host.textContent).toContain('Back to how it was before tidying up.')
  })

  it.each([
    ['the AI of the project', workOf([]), 'openai', 'run'],
    ['nothing while nobody can say which AI that is', null, null, 'checking'],
  ] as const)('asks %s', async (_name, snapshot, provider, expected) => {
    const { api } = fakeBridge()
    const settings = defaultAiSettings()
    settings.providers.openai = { apiKey: 'sk-1', model: 'gpt-5' }
    const talkAi = { provider: 'openai', model: 'gpt-5' }
    const asked: { provider?: string; gate?: string } = {}
    let current: () => AiSettings
    window.projectWorkApi = {} as typeof window.projectWorkApi
    await render({
      bridge: api,
      work: {
        ...WORK,
        snapshot: snapshot && { ...snapshot, settings: { ...snapshot.settings, talkAi } },
      },
      ai: { settings },
      readSettings: async () => settings,
      createTransport: (getSettings) => {
        current = getSettings
        return { stream: vi.fn() } as unknown as AgentTransport
      },
      consolidate: async ({ gate }) => {
        asked.gate = gate!().kind
        asked.provider = current()?.provider
        return { status: 'nothing' }
      },
    })
    await openTab('Memory')
    await click(buttonNamed('Tidy up'))
    delete window.projectWorkApi
    expect(asked).toEqual({ gate: expected, provider: provider ?? undefined })
  })

  it('sends nothing while nothing is connected and points to the AI settings', async () => {
    const { bridge, api } = fakeBridge()
    const consolidate = vi.fn(async (options: { gate: () => { kind: string } }) => {
      const gate = options.gate()
      return gate.kind === 'run'
        ? ({ status: 'nothing' } as const)
        : ({ status: 'not-ready', gate } as never)
    })
    const settings = defaultAiSettings()
    const shown = await render({
      bridge: api,
      ai: {
        settings,
        connection: {
          statuses: {
            'claude-code': {
              provider: 'claude-code',
              state: 'not-installed',
              meteredAccepted: false,
            },
            codex: { provider: 'codex', state: 'not-installed', meteredAccepted: false },
          },
        } as unknown as ProjectAi['connection'],
      },
      readSettings: async () => settings,
      consolidate: consolidate as never,
    })
    await openTab('Memory')
    await click(buttonNamed('Tidy up'))
    expect(consolidate).toHaveBeenCalledTimes(1)
    expect(bridge.applyMemoryConsolidation).not.toHaveBeenCalled()
    await click(buttonNamed('Open AI settings'))
    expect(shown.openSettings).toHaveBeenCalledTimes(1)
  })

  it('waits behind the first-connection notice without running', async () => {
    const { api } = fakeBridge()
    const consolidate = vi.fn()
    const shown = await render({ bridge: api, ai: { noticeDue: true }, consolidate })
    await openTab('Memory')
    await click(buttonNamed('Tidy up'))
    expect(consolidate).not.toHaveBeenCalled()
    expect(shown.askNotice).toHaveBeenCalledTimes(1)
  })
})

describe('files', () => {
  it('lists what the AI sees through a scope, hides one, and restores an ignored one', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    await openTab('Files')
    expect(bridge.openScope).toHaveBeenCalledWith({ projectId: 'new' })
    expect(bridge.listFiles).toHaveBeenCalledWith({ scope: 'scope-1', offset: 0, limit: 200 })
    expect(bridge.closeScope).toHaveBeenCalledWith({ scope: 'scope-1' })
    const cloud = rowOf('data-rel-path', 'cloud/notes.pdf')
    expect(cloud.textContent).toContain('Not on this PC')
    expect(cloud.textContent).toContain('PDF')
    expect(rowOf('data-rel-path', 'plan.docx').textContent).toContain('20 KB')

    await click(buttonNamed('Hide from AI: plan.docx'))
    expect(bridge.addIgnore).toHaveBeenCalledWith({ projectId: 'new', relPath: 'plan.docx' })

    const ignored = host.querySelector('.settings-ignored-list')!
    expect(ignored.textContent).toContain('secret.xlsx')
    await click(buttonNamed('Undo: secret.xlsx'))
    expect(bridge.removeIgnore).toHaveBeenCalledWith({ projectId: 'new', relPath: 'secret.xlsx' })
  })

  it('reads the next page on "Show more"', async () => {
    const { bridge, api } = fakeBridge()
    bridge.listFiles.mockResolvedValueOnce({ files: FILES, total: 3 }).mockResolvedValueOnce({
      files: [{ relPath: 'z.md', ext: 'md', sizeBytes: 10, mtimeMs: 0, cloudOnly: false }],
      total: 3,
    })
    await render({ bridge: api })
    await openTab('Files')
    await click(buttonNamed('Show more'))
    expect(bridge.listFiles).toHaveBeenLastCalledWith({ scope: 'scope-1', offset: 2, limit: 200 })
    expect(host.querySelectorAll('.settings-file-list .settings-row').length).toBe(3)
  })
})

describe('chats', () => {
  it('has main open a chat: in its document, or in the AI panel of this tab', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api, section: 'chats' })
    expect(bridge.listChats).toHaveBeenCalledWith({ projectId: 'new' })
    const home = rowOf('data-chat-id', 'c2')
    expect(home.textContent).toContain('Other PC')
    expect(home.textContent).toContain('Home')
    for (const id of ['c1', 'c2']) {
      await click(rowOf('data-chat-id', id).querySelector<HTMLButtonElement>('.settings-row-main')!)
      expect(bridge.openDocumentChat).toHaveBeenLastCalledWith({ projectId: 'new', chatId: id })
    }
  })

  it('renames a chat and deletes one only after the confirm', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    await openTab('Chats')
    await click(buttonNamed('Rename: Plan review'))
    const input = host.querySelector<HTMLInputElement>('.settings-inline-input')!
    await type(input, 'Plan, second pass')
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    await flush()
    expect(bridge.renameChat).toHaveBeenCalledWith({
      projectId: 'new',
      chatId: 'c1',
      title: 'Plan, second pass',
    })

    // Escape closes the dialog and nothing below it
    await click(buttonNamed('Delete: Plan review'))
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    await act(async () => void buttonNamed('Cancel').dispatchEvent(escape))
    expect(escape.defaultPrevented).toBe(true)
    expect(host.querySelector('[role="dialog"]')).toBeNull()

    await click(buttonNamed('Delete: Plan review'))
    expect(bridge.deleteChat).not.toHaveBeenCalled()
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain('Plan review')
    await click(buttonNamed('Cancel', dialog))
    expect(bridge.deleteChat).not.toHaveBeenCalled()
    await click(buttonNamed('Delete: Plan review'))
    await click(buttonNamed('Delete', host.querySelector('[role="dialog"]')!))
    expect(bridge.deleteChat).toHaveBeenCalledWith({ projectId: 'new', chatId: 'c1' })
  })
})

describe('the screen follows the folder (no stale text, no silent overwrite)', () => {
  it('reads the project again for a new [View] request and shows what changed outside', async () => {
    let instructions = 'Write formally.'
    const { bridge, api } = fakeBridge((id) =>
      detailOf(item({ id, name: 'Old report' }), { instructions }),
    )
    await render({ bridge: api })
    const box = () => host.querySelector<HTMLTextAreaElement>('.settings-text')!
    expect(box().value).toBe('Write formally.')
    instructions = 'Write formally.\nDates as 2026. 10. 30.'
    const reads = bridge.getProjectDetail.mock.calls.length
    await ask('instructions')
    expect(bridge.getProjectDetail.mock.calls.length).toBeGreaterThan(reads)
    expect(box().value).toBe('Write formally.\nDates as 2026. 10. 30.')
  })

  it('shows memory another window wrote without leaving the screen', async () => {
    let entries = ['The deadline is Friday. (2026-10-20)']
    const { api, announce } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), { memoryEntries: entries }),
    )
    await render({ bridge: api })
    await openTab('Memory')
    entries = [...entries, 'Approvals on Tuesday. (2026-10-30)']
    await announce({ projectId: 'other', part: 'memory' })
    expect(host.querySelector('.settings-memory-list')?.textContent).not.toContain('Tuesday')
    await announce({ projectId: 'new', part: 'memory' })
    expect(host.querySelector('.settings-memory-list')?.textContent).toContain('Tuesday')
  })

  it('reads again when the window comes back to the front', async () => {
    const { bridge, api } = fakeBridge()
    await render({ bridge: api })
    const reads = bridge.getProjectDetail.mock.calls.length
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await flush()
    expect(bridge.getProjectDetail.mock.calls.length).toBe(reads + 1)
  })

  it('keeps an edited draft when the file changes, and asks before writing over it', async () => {
    let instructions = 'Write formally.'
    const { bridge, api, announce } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), { instructions }),
    )
    await render({ bridge: api })
    const box = host.querySelector<HTMLTextAreaElement>('.settings-text')!
    await type(box, 'Write formally. Use tables.')
    // someone changes the file meanwhile; the edited draft stays as typed
    instructions = 'Write formally. Dates as 2026. 10. 30.'
    await announce({ projectId: 'new', part: 'instructions' })
    expect(box.value).toBe('Write formally. Use tables.')
    await click(buttonNamed('Save'))
    expect(bridge.saveInstructions).not.toHaveBeenCalled()
    expect(host.textContent).toContain('This file changed elsewhere while you were editing it.')

    await click(buttonNamed('Reload'))
    expect(host.querySelector<HTMLTextAreaElement>('.settings-text')!.value).toBe(
      'Write formally. Dates as 2026. 10. 30.',
    )
    expect(bridge.saveInstructions).not.toHaveBeenCalled()

    await type(host.querySelector<HTMLTextAreaElement>('.settings-text')!, 'Mine.')
    instructions = 'Theirs.'
    await click(buttonNamed('Save'))
    await click(buttonNamed('Save anyway'))
    expect(bridge.saveInstructions).toHaveBeenCalledWith({ projectId: 'new', text: 'Mine.' })
  })

  it('saves at once when the file did not change, and follows the file while the draft is untouched', async () => {
    let instructions = 'Write formally.'
    const { bridge, api, announce } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), { instructions }),
    )
    await render({ bridge: api })
    instructions = 'Changed outside.'
    await announce({ projectId: 'new', part: 'instructions' })
    const box = host.querySelector<HTMLTextAreaElement>('.settings-text')!
    expect(box.value).toBe('Changed outside.')
    await type(box, 'Changed outside. Plus mine.')
    await click(buttonNamed('Save'))
    expect(bridge.saveInstructions).toHaveBeenCalledWith({
      projectId: 'new',
      text: 'Changed outside. Plus mine.',
    })
  })

  it('asks before an "edit all" of the memory writes over a change made meanwhile', async () => {
    let memory = '- a (2026-10-30)\n'
    const { bridge, api } = fakeBridge((id) =>
      detailOf(item({ id, name: 'New plan' }), { memory, memoryEntries: ['a (2026-10-30)'] }),
    )
    await render({ bridge: api })
    await openTab('Memory')
    await click(buttonNamed('Edit all'))
    await type(host.querySelector<HTMLTextAreaElement>('.settings-text')!, '- mine\n')
    memory = '- a (2026-10-30)\n- b (2026-10-30)\n'
    await click(buttonNamed('Save'))
    expect(bridge.saveMemory).not.toHaveBeenCalled()
    await click(buttonNamed('Save anyway'))
    expect(bridge.saveMemory).toHaveBeenCalledWith({ projectId: 'new', text: '- mine\n' })
  })
})

describe('moving between the sections', () => {
  it('opens at the asked section, and a later request moves there', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api, section: 'memory' })
    expect(selectedTab()).toBe('Memory')
    expect(host.querySelector('[role="tabpanel"]')?.getAttribute('data-section')).toBe('memory')
    await ask('instructions')
    expect(selectedTab()).toBe('Instructions')
  })

  it('goes through the sections with the arrow keys', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api, section: 'general' })
    const press = (key: string) =>
      act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      })
    host.querySelector<HTMLElement>('[role="tab"][tabindex="0"]')!.focus()
    await press('ArrowRight')
    expect(selectedTab()).toBe('Handing over work')
    await press('ArrowRight')
    expect(selectedTab()).toBe('Instructions')
    expect(document.activeElement?.textContent).toBe('Instructions')
    for (let i = 0; i < 3; i++) await press('ArrowLeft')
    expect(selectedTab()).toBe('Chats')
  })

  it('keeps what was typed when an AI panel’s [View] asks for a section meanwhile', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api })
    await type(host.querySelector<HTMLTextAreaElement>('.settings-text')!, 'Half a sentence')
    await ask('memory')
    await ask('instructions')
    expect(host.querySelector<HTMLTextAreaElement>('.settings-text')!.value).toBe('Half a sentence')
  })

  it('keeps what was typed while another view is shown, and after the tab was closed', async () => {
    const { api } = fakeBridge()
    const text = () => host.querySelector('textarea')!
    await render({ bridge: api })
    await type(text(), 'Write plainly.')
    await cover(true)
    expect(host.querySelector<HTMLElement>('.project-view')!.hidden).toBe(true)
    await cover(false)
    expect(text().value).toBe('Write plainly.')

    const open = async (section: ProjectSettingsProps['section']) => {
      act(() => root.unmount())
      root = createRoot(host)
      await render({ bridge: api, section })
    }
    await open('instructions')
    expect(text().value).toBe('Write plainly.')
    // back to what the file has, and that is all that is remembered
    await click(buttonNamed('Cancel'))
    expect(text().value).toBe('Write formally.')
    expect(localStorage).toHaveLength(0)

    await ask('memory')
    await click(buttonNamed('Edit all'))
    await type(text(), 'Nothing.')
    await open('memory')
    expect(text().value).toBe('Nothing.')
    await click(buttonNamed('Save'))
    expect(localStorage).toHaveLength(0)
  })

  it('asks when the file changed since what was typed before the tab was closed', async () => {
    let instructions = 'Write formally.'
    const { bridge, api } = fakeBridge(() => detailOf(PROJECTS[2]!, { instructions }))
    await render({ bridge: api })
    await type(host.querySelector('textarea')!, 'Write plainly.')
    act(() => root.unmount())
    root = createRoot(host)
    instructions = 'Written elsewhere.'
    await render({ bridge: api })
    expect(host.querySelector('textarea')!.value).toBe('Write plainly.')
    await click(buttonNamed('Save'))
    expect(bridge.saveInstructions).not.toHaveBeenCalled()
    expect(buttonNamed('Save anyway')).toBeTruthy()
  })

  it('has no chats and no [Tidy up] while AI is off', async () => {
    ;(window as unknown as Record<string, unknown>).aiOfficeEditorChoice = {
      get: async () => ({ off: [], aiFeatures: false, locked: false }),
      onChange: () => () => undefined,
    }
    const { api } = fakeBridge()
    await render({ bridge: api, section: 'memory' })
    expect([...host.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual([
      'General',
      'Instructions',
      'Memory',
      'Files',
    ])
    expect(buttons().map((each) => each.textContent)).not.toContain('Tidy up')
    delete (window as unknown as Record<string, unknown>).aiOfficeEditorChoice
  })
})

describe('general', () => {
  it('takes the project off the list, and picks a missing folder again', async () => {
    const gone = item({ id: 'gone', name: 'Gone', missing: true })
    const { bridge, api } = fakeBridge(() => detailOf(gone))
    bridge.relocateProject.mockResolvedValueOnce({
      status: 'refused',
      reason: 'different-project',
    } as never)
    await render({ bridge: api, project: gone, section: 'general' })
    expect(buttons().map((each) => each.textContent)).not.toContain('Open in File Explorer')
    await click(buttonNamed('Choose the folder again'))
    expect(bridge.relocateProject).toHaveBeenCalledWith({ projectId: 'gone' })
    expect(host.querySelector('[data-problem="refused"]')?.textContent).toContain('another project')
    await click(buttonNamed('Remove from list'))
    expect(bridge.removeFromList).toHaveBeenCalledWith({ projectId: 'gone' })
  })

  it('says the trust state once', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api, section: 'general' })
    const said = [...host.querySelectorAll('.settings-trust [role="status"]')]
    expect(said.map((each) => each.textContent)).toEqual([
      'Status: sending instructions and memory to the AI',
    ])
  })
})

describe('the file list', () => {
  it('opens a file in the app', async () => {
    const { api } = fakeBridge()
    await render({ bridge: api, section: 'files' })
    await click(buttonNamed('Open in the app: cloud/notes.pdf'))
    expect(openPath).toHaveBeenCalledWith('D:\\work\\New plan\\cloud\\notes.pdf')
  })
})
