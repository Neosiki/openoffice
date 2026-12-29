/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type {
  AiSettings,
  AiStreamChunk,
  AiStreamRequest,
  SubscriptionStatusMap,
} from '@genoffice/ai-provider'
import type {
  AppendProjectChatArgs,
  ProjectChatAppendedEvent,
  ProjectChatRef,
  ProjectContextBundle,
  ProjectFolderApi,
  ProjectListItem,
  ProjectNotice,
  ProjectSelection,
} from '@genoffice/project-store'
import { projectPanelText } from '@genoffice/ui'
import type { HomeApi } from '../src/shared/home-api'
import { KbAskPanel, type AskedProject } from '../src/renderer/src/KbAskPanel'
import {
  askScopeFailure,
  openAskScope,
  storedProposals,
  storedToolNotes,
  toolRecordOf,
} from '../src/renderer/src/kb-ask-project'
import { kbAskProjectText } from '../src/renderer/src/kb-ask-project-strings'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import { LocaleProvider } from '../src/renderer/src/locale'
import { strings } from '../src/renderer/src/strings'
import type { SubscriptionConnection } from '../src/renderer/src/subscription-client'
import { KB_GROUP_EMPTY } from '../src/main/knowledge-base'
import { PROJECT_UNAVAILABLE } from '../src/main/projects/project-tools'

/**
 * The question panel on home and in a project's own tab (spec 5.3, 5.5, 5.6).
 * The project folder bridge is a fake, as is the provider: nothing here reaches
 * Claude or Codex, and no folder is written. Home has no project: nothing is
 * recorded and the chat stays in memory. In a tab the run reads the folder plus
 * the starred scope, prepares the project context before the request goes out,
 * carries the project tools and records the exchange in the folder; the chat
 * menu, a chat opened from elsewhere, memory lines and notices.
 */

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const LEASE = {
  path: '/kb/a/lease.docx',
  folder: 'a',
  name: 'lease.docx',
  ext: 'docx',
  sizeBytes: 10,
}

const PROJECT: ProjectListItem = {
  id: 'p1',
  name: 'Annual report',
  path: '/work/annual-report',
  pinned: false,
  lastUsedAt: '2026-10-29T10:00:00.000Z',
  missing: false,
  unwritable: false,
  syncFolder: false,
}

const context = (notices: ProjectNotice[] = []): ProjectContextBundle => ({
  projectId: 'p1',
  name: PROJECT.name,
  trust: 'use',
  instructions: { text: 'Write in short sentences.', sources: ['instructions'] },
  memory: null,
  files: [
    {
      relPath: 'drafts/plan.docx',
      ext: 'docx',
      sizeBytes: 100,
      mtimeMs: Date.parse('2026-10-28T00:00:00Z'),
      cloudOnly: false,
    },
  ] as ProjectContextBundle['files'],
  filesOmitted: 0,
  canRemember: true,
  notices,
})

let host: HTMLDivElement
let root: Root
let stored: AiSettings
let streamListeners: Array<(chunk: AiStreamChunk) => void>
let aiStream: ReturnType<typeof vi.fn<(request: AiStreamRequest) => Promise<void>>>
let kbOpenScope: ReturnType<typeof vi.fn<(group: unknown) => Promise<string>>>
let kbCloseScope: ReturnType<typeof vi.fn<(scope: string) => Promise<void>>>
let kbList: ReturnType<typeof vi.fn<(scope?: string) => Promise<(typeof LEASE)[]>>>
let starred: (typeof LEASE)[]
let kbNewConversation: ReturnType<typeof vi.fn<() => Promise<void>>>
let groups: string[]
/** the order the bridge and the provider were called in */
let calls: string[]
let selection: ProjectSelection
let notices: ProjectNotice[]
let contextStatus: 'ok' | 'missing'
/** main refuses the knowledge scope: the project left the list or its folder is gone */
let kbProjectGone: boolean
let appendedListeners: Array<(event: ProjectChatAppendedEvent) => void>
let openChatListeners: Array<(event: ProjectChatRef) => void>
/** what main was told of runs: true when one starts, false when it ends */
let told: boolean[]
/** set: the next project contexts wait for it */
let contextGate: Promise<void> | null
let bridge: { [K in keyof ProjectFolderApi]: ReturnType<typeof vi.fn> }

beforeEach(() => {
  Element.prototype.scrollTo = () => undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  stored = defaultAiSettings()
  streamListeners = []
  calls = []
  groups = ['Unit A']
  starred = [LEASE]
  // main gives a project's tab its project, whatever is asked
  selection = { projectId: 'p1', initialChatId: null }
  onView.mockClear()
  onNoticeAcknowledge.mockClear()
  notices = []
  contextStatus = 'ok'
  kbProjectGone = false
  appendedListeners = []
  openChatListeners = []
  told = []
  contextGate = null
  aiStream = vi.fn(async () => {
    calls.push('aiStream')
  })
  let minted = 0
  kbOpenScope = vi.fn(async (request: unknown) => {
    calls.push('kbOpenScope')
    if (request && typeof request === 'object' && (request as { projectId?: string }).projectId) {
      if (kbProjectGone) throw new Error(PROJECT_UNAVAILABLE)
    }
    return `kb-scope-${++minted}`
  })
  kbCloseScope = vi.fn(async () => undefined)
  kbList = vi.fn(async () => starred)
  kbNewConversation = vi.fn(async () => undefined)
  window.aiOffice = {
    kbList,
    kbSearch: vi.fn(async () => []),
    kbRead: vi.fn(async () => ({ text: '', totalChars: 0, offset: 0 })),
    kbOpenScope,
    kbCloseScope,
    kbNewConversation,
    starredGroups: async () => groups,
    starred: async () => ({ totalAll: 1 }),
    aiGetSettings: async () => stored,
    getAiSettings: async () => stored,
    setAiSettings: async () => undefined,
    aiStream,
    aiStreamCancel: async () => undefined,
    onAiStream: (handler: (chunk: AiStreamChunk) => void) => {
      streamListeners.push(handler)
      return () => {
        streamListeners = streamListeners.filter((listener) => listener !== handler)
      }
    },
  } as unknown as HomeApi

  let chatSeq = 0
  let messageSeq = 0
  const fake: Partial<Record<keyof ProjectFolderApi, (...args: never[]) => unknown>> = {
    listProjects: async () => [PROJECT],
    addFolder: async () => ({ status: 'refused', reason: 'protected' }),
    getDefaultParentFolder: async () => '/docs/IeumOffice',
    getSelection: async () => selection,
    setSelection: async (args: { projectId: string | null }) => {
      selection = { projectId: args.projectId, initialChatId: null }
      return selection
    },
    listChats: async () => ({
      chats: [
        {
          id: 'old-chat',
          title: 'Budget questions',
          updatedAt: '2026-10-28T09:00:00.000Z',
          lastEditor: 'docs',
          foreign: false,
        },
      ],
      legacy: null,
    }),
    newChat: async () => ({ chatId: `chat-${++chatSeq}` }),
    openChat: async (args: ProjectChatRef) => ({
      status: 'ok',
      info: { title: 'Budget questions' },
      foreign: false,
      messages: [
        {
          seq: 1,
          ts: '2026-10-28T09:00:00.000Z',
          role: 'user',
          text: 'What did we spend on paper?',
          editor: 'docs',
          origin: 'x',
        },
        {
          seq: 2,
          ts: '2026-10-28T09:00:05.000Z',
          role: 'assistant',
          text: 'About 120,000 won.',
          editor: 'docs',
          origin: 'x',
          fileRef: 'drafts/plan.docx',
          tools: [
            { name: 'docs_read', summary: 'Read' },
            { name: 'docs_edit', summary: 'Edit' },
          ],
        },
      ],
      chatId: args.chatId,
    }),
    appendChat: async (args: AppendProjectChatArgs) => {
      calls.push(`appendChat:${args.role}`)
      return {
        status: 'saved',
        message: {
          ...args,
          seq: ++messageSeq,
          ts: '2026-10-30T00:00:00.000Z',
          editor: 'home',
          origin: 'me',
        },
      }
    },
    renameChat: async () => ({ status: 'ok' }),
    deleteChat: async () => ({ status: 'ok' }),
    readContext: async () => {
      calls.push('readContext')
      if (contextGate) await contextGate
      return contextStatus === 'ok'
        ? { status: 'ok', context: context(notices) }
        : { status: 'missing' }
    },
    noteRun: async ({ active }: { active: boolean }) => {
      told.push(active)
    },
    openScope: async () => {
      calls.push('openScope')
      return 'project-scope-1'
    },
    closeScope: async () => {
      calls.push('closeScope')
    },
    listFiles: async () => ({ files: [], total: 0 }),
    search: async () => ({ hits: [], total: 0 }),
    read: async () => ({ status: 'ok', text: '', offset: 0, totalChars: 0 }),
    remember: async (args: { change: unknown }) => ({ status: 'ok', change: args.change }),
    editMemory: async (args: { change: unknown }) => ({ status: 'ok', change: args.change }),
    openProjectScreen: async () => undefined,
    onChatMessageAppended: (listener: (event: ProjectChatAppendedEvent) => void) => {
      appendedListeners.push(listener)
      return () => undefined
    },
    onOpenChat: (listener: (event: ProjectChatRef) => void) => {
      openChatListeners.push(listener)
      return () => undefined
    },
  }
  bridge = Object.fromEntries(
    Object.entries(fake).map(([name, fn]) => [name, vi.fn(fn as (...args: unknown[]) => unknown)]),
  ) as typeof bridge
  window.projectFolderApi = bridge as unknown as ProjectFolderApi
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.projectFolderApi
})

const READY: SubscriptionStatusMap = {
  'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
  codex: { provider: 'codex', state: 'signed-out', meteredAccepted: false },
}

const connection: SubscriptionConnection = {
  statuses: READY,
  busy: false,
  failed: {},
  codexImageAvailable: false,
  install: vi.fn(),
  login: vi.fn(),
  switchAccount: vi.fn(),
  logout: vi.fn(),
  recheck: vi.fn(),
  refresh: vi.fn(),
  acceptMetered: vi.fn(async () => undefined),
  openInstallHelp: vi.fn(),
}

const settle = async (rounds = 10): Promise<void> => {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

const onView = vi.fn<AskedProject['onView']>()
const onNoticeAcknowledge = vi.fn()

interface Rendered {
  project?: ProjectListItem | null
  noticeDue?: boolean
  onOpenPath?: (path: string) => void
}

/** in the tab of PROJECT; `project: null` is home */
async function renderPanel({
  project = PROJECT,
  noticeDue = false,
  onOpenPath = vi.fn(),
}: Rendered = {}): Promise<void> {
  await act(async () => {
    root.render(
      createElement(
        LocaleProvider,
        { initial: 'en' },
        createElement(KbAskPanel, {
          connection,
          aiSettings: stored,
          noticeDue,
          onOpenAiSettings: vi.fn(),
          onOpenPath,
          ...(project
            ? {
                project: {
                  item: project,
                  onView,
                  onNoticeAcknowledge,
                  onTaken: vi.fn(),
                  headActions: null,
                  work: { snapshot: null, isRead: true, reload: vi.fn(), changeSettings: vi.fn() },
                  appSettings: stored,
                  talkAi: null,
                  writeSettings: null,
                  connectAsked: { count: 0, ai: 'talk' },
                  onShow: vi.fn(),
                  offersDraft: false,
                },
              }
            : { onGoToRecents: vi.fn() }),
        }),
      ),
    )
    await settle()
  })
}

async function click(element: Element | null | undefined): Promise<void> {
  expect(element).toBeTruthy()
  await act(async () => {
    ;(element as HTMLElement).click()
    await settle()
  })
}

async function ask(text: string): Promise<void> {
  const box = host.querySelector<HTMLTextAreaElement>('textarea')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    setValue.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(host.querySelector('.ai-send-btn:not(.ai-stop-btn)'))
}

async function answer(chunks: Array<Omit<AiStreamChunk, 'requestId'>>): Promise<void> {
  const request = aiStream.mock.calls.at(-1)![0]
  await act(async () => {
    for (const chunk of chunks) {
      for (const listener of [...streamListeners]) {
        listener({ requestId: request.requestId, ...chunk })
      }
    }
    await settle()
  })
}

const lastRequest = (): AiStreamRequest => aiStream.mock.calls.at(-1)![0]
const toolNames = (): string[] => lastRequest().tools.map((tool) => tool.name)
const texts = (): string[] =>
  Array.from(host.querySelectorAll('.kb-ask-msg')).map((m) => m.textContent ?? '')

describe('on home', () => {
  const home = () => renderPanel({ project: null })
  beforeEach(() => {
    // main never gives home a project
    selection = { projectId: null, initialChatId: null }
  })

  it('tells main that a conversation begins when the panel comes and ends when it goes', async () => {
    await home()
    expect(kbNewConversation).toHaveBeenCalledTimes(1)
    await ask('What about pets?')
    await answer([{ type: 'delta', text: 'Allowed.' }, { type: 'done' }])
    expect(kbNewConversation).toHaveBeenCalledTimes(1)
    act(() => root.render(null))
    expect(kbNewConversation).toHaveBeenCalledTimes(2)
  })

  it('has no project to choose and no chats of one', async () => {
    await home()
    expect(host.querySelector('.ai-project-chip')).toBeNull()
    expect(host.querySelector('.ai-project-chat-menu')).toBeNull()
    expect(host.querySelector('.kb-ask-headbar')!.textContent).toContain(strings.en.askTitle)
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.placeholder).toBe(
      strings.en.askPlaceholder,
    )
  })

  it('keeps the chat in memory: nothing recorded, no project scope, no project tools', async () => {
    await home()
    await ask('What about pets?')
    expect(kbOpenScope).not.toHaveBeenCalled()
    expect(bridge.readContext).not.toHaveBeenCalled()
    expect(bridge.openScope).not.toHaveBeenCalled()
    expect(toolNames().filter((name) => name.startsWith('project_'))).toEqual([])
    // a project's tab hands documents over instead
    expect(toolNames()).toContain('create_document')
    await answer([{ type: 'delta', text: 'Allowed.' }, { type: 'done' }])
    expect(bridge.appendChat).not.toHaveBeenCalled()
    expect(host.querySelector('.kb-ask-nosave')!.textContent).toBe(strings.en.askNoSave)
    // main still hears that an AI ran in this window
    expect(told).toEqual([true, false])
  })

  it('asks one group only, as before', async () => {
    await home()
    await click(
      Array.from(host.querySelectorAll('.kb-ask-scope button')).find(
        (b) => b.textContent === 'Unit A',
      ),
    )
    await ask('What about pets?')
    expect(kbOpenScope).toHaveBeenCalledWith('Unit A')
  })

  it('behaves as before when the window has no project folder bridge', async () => {
    delete window.projectFolderApi
    await home()
    await ask('What about pets?')
    expect(aiStream).toHaveBeenCalledTimes(1)
  })
})

const folderGone = projectTabText('en', 'ai', 'folderGone')

const QUESTION_SURFACE = {
  version: '1.0',
  createSurface: {
    surfaceId: 'evening',
    catalogId: 'ieumoffice.com:question-card/v1',
    components: [
      { id: 'root', component: 'Column', children: ['title', 'when'] },
      { id: 'title', component: 'Text', text: 'Shape the plan' },
      {
        id: 'when',
        component: 'ChoicePicker',
        label: 'When is it?',
        variant: 'mutuallyExclusive',
        options: [
          { label: 'Morning', value: 'morning' },
          { label: 'Evening', value: 'evening' },
        ],
        value: { '@path': '/when' },
      },
    ],
    dataModel: { when: [] },
  },
}

describe('in the tab of a project', () => {
  it('starts with a new chat of the project, shows the chat menu, and asks nothing', async () => {
    await renderPanel()
    expect(bridge.newChat).toHaveBeenCalledWith({ projectId: 'p1' })
    expect(host.querySelector('.ai-panel-header .ai-project-chat-menu')).not.toBeNull()
    expect(host.querySelector('.ai-project-chip')).toBeNull()
    expect(bridge.readContext).not.toHaveBeenCalled()
    expect(bridge.setSelection).not.toHaveBeenCalled()
    expect(aiStream).not.toHaveBeenCalled()
  })

  it('holds a question asked before its chat is open, and never sends it without the project', async () => {
    let known!: (value: ProjectSelection) => void
    bridge.getSelection.mockImplementationOnce(
      () => new Promise<ProjectSelection>((resolve) => (known = resolve)),
    )
    await renderPanel()
    await ask('Summarise the plan')
    expect(aiStream).not.toHaveBeenCalled()
    expect(kbOpenScope).not.toHaveBeenCalled()
    await act(async () => {
      known(selection)
      await settle(20)
    })
    expect(aiStream).toHaveBeenCalledTimes(1)
    expect(kbOpenScope).toHaveBeenCalledWith({ group: null, projectId: 'p1' })
    expect(bridge.appendChat).toHaveBeenCalledTimes(1)
  })

  it('sends nothing when the project left the list before its chat could open', async () => {
    selection = { projectId: null, initialChatId: null }
    await renderPanel()
    await ask('Summarise the plan')
    expect(aiStream).not.toHaveBeenCalled()
    expect(host.querySelector('.kb-ask-error')!.textContent).toBe(folderGone)
    expect(kbCloseScope).toHaveBeenCalledWith('kb-scope-1')
    expect(told.at(-1)).toBe(false)
  })

  it('shows the first-connection notice in itself and sends nothing before it', async () => {
    await renderPanel({ noticeDue: true })
    await ask('Summarise the plan')
    expect(aiStream).not.toHaveBeenCalled()
    await click(host.querySelector('.ai-sub-notice button'))
    expect(onNoticeAcknowledge).toHaveBeenCalledTimes(1)
  })

  it('reads the project plus All, prepares the context before the request, and offers the project tools', async () => {
    await renderPanel()
    await ask('Summarise the plan')
    expect(kbOpenScope).toHaveBeenCalledWith({ group: null, projectId: 'p1' })
    expect(kbList).toHaveBeenLastCalledWith('kb-scope-1')
    // the project context and its run scope are ready before the request goes out
    expect(calls.indexOf('readContext')).toBeGreaterThan(-1)
    expect(calls.indexOf('readContext')).toBeLessThan(calls.indexOf('aiStream'))
    expect(calls.indexOf('openScope')).toBeLessThan(calls.indexOf('aiStream'))
    expect(toolNames()).toEqual(
      expect.arrayContaining([
        'search_knowledge_base',
        'project_list_files',
        'project_search',
        'project_read',
        'project_remember',
      ]),
    )
    // the project goes into the system prompt, not into the question
    expect(lastRequest().system).toContain(PROJECT.name)
    expect(lastRequest().system).toContain('Write in short sentences.')
    expect(JSON.stringify(lastRequest().messages)).not.toContain('Write in short sentences.')
  })

  it('keeps the group choice: the scope covers the project plus that group', async () => {
    await renderPanel()
    await click(
      Array.from(host.querySelectorAll('.kb-ask-scope button')).find(
        (b) => b.textContent === 'Unit A',
      ),
    )
    await ask('Summarise the plan')
    expect(kbOpenScope).toHaveBeenCalledWith({ group: 'Unit A', projectId: 'p1' })
  })

  it('asks even when nothing is starred: the folder is there to read', async () => {
    starred = []
    await renderPanel()
    expect(host.querySelector('.kb-ask-hero')).toBeNull()
    await ask('Summarise the plan')
    expect(aiStream).toHaveBeenCalledTimes(1)
  })

  it('records the question and the answer in the project chat, and closes the scopes', async () => {
    await renderPanel()
    await ask('Summarise the plan')
    await answer([{ type: 'delta', text: 'It has three parts.' }, { type: 'done' }])
    expect(bridge.appendChat).toHaveBeenCalledTimes(2)
    expect(bridge.appendChat.mock.calls[0]![0]).toMatchObject({
      projectId: 'p1',
      chatId: 'chat-1',
      role: 'user',
      text: 'Summarise the plan',
    })
    expect(bridge.appendChat.mock.calls[1]![0]).toMatchObject({
      role: 'assistant',
      text: 'It has three parts.',
    })
    expect(bridge.closeScope).toHaveBeenCalledWith({ scope: 'project-scope-1' })
    expect(kbCloseScope).toHaveBeenCalledWith('kb-scope-1')
    expect(host.querySelector('.kb-ask-nosave')).toBeNull()
  })

  it('sends nothing when main refuses the scope because the project folder is gone', async () => {
    kbProjectGone = true
    await renderPanel()
    await ask('Summarise the plan')
    expect(aiStream).not.toHaveBeenCalled()
    expect(bridge.readContext).not.toHaveBeenCalled()
    expect(bridge.appendChat).not.toHaveBeenCalled()
    expect(host.querySelector('.kb-ask-error')!.textContent).toBe(folderGone)
  })

  it('sends nothing when the project context finds the folder gone, and gives the scope back', async () => {
    contextStatus = 'missing'
    await renderPanel()
    await ask('Summarise the plan')
    expect(bridge.readContext).toHaveBeenCalled()
    expect(bridge.openScope).not.toHaveBeenCalled()
    expect(aiStream).not.toHaveBeenCalled()
    expect(bridge.appendChat).not.toHaveBeenCalled()
    expect(kbCloseScope).toHaveBeenCalledWith('kb-scope-1')
    expect(host.querySelector('.kb-ask-error')!.textContent).toBe(folderGone)
  })

  it('shows what the send brought up, and [View] shows it: a section, or the documents', async () => {
    notices = [{ kind: 'memory-changed' }, { kind: 'shared-changed' }, { kind: 'unwritable' }]
    await renderPanel()
    await ask('Summarise the plan')
    const notice = host.querySelector('[data-notice="memory-changed"]')
    expect(notice!.textContent).toContain(projectPanelText('en', 'memoryChanged'))
    expect(host.querySelector('[data-notice="unwritable"]')).not.toBeNull()
    await click(notice!.querySelector('button'))
    expect(onView).toHaveBeenLastCalledWith('memory')
    await click(host.querySelector('[data-notice="shared-changed"] button'))
    expect(onView).toHaveBeenLastCalledWith(undefined)
  })

  it('shows a memory line for project_remember, and [Remove] takes the entry out', async () => {
    await renderPanel()
    await ask('Remember that the deadline is Friday')
    await answer([
      {
        type: 'tool-call',
        toolCall: {
          id: 't1',
          name: 'project_remember',
          input: { op: 'add', text: 'Deadline is Friday (2026-10-30)' },
        },
      },
      { type: 'done' },
    ])
    await answer([{ type: 'delta', text: 'Noted.' }, { type: 'done' }])
    const line = host.querySelector('[data-memory-op="add"]')
    expect(line!.textContent).toContain('Deadline is Friday (2026-10-30)')
    // the record keeps the remember output, so the line comes back when the chat reopens
    const answerRecord = bridge.appendChat.mock.calls.at(-1)![0] as AppendProjectChatArgs
    expect(answerRecord.tools?.[0]).toMatchObject({ name: 'project_remember' })
    expect(answerRecord.tools?.[0]?.output).toContain('Memory updated: ')
    await click(line!.querySelector('button'))
    expect(bridge.editMemory).toHaveBeenCalledWith({
      projectId: 'p1',
      change: { op: 'remove', text: 'Deadline is Friday (2026-10-30)' },
    })
    expect(host.querySelector('[data-memory-op="remove"]')).not.toBeNull()
  })

  it('"New chat" in the chat menu starts a new project chat and clears the transcript', async () => {
    await renderPanel()
    await ask('Summarise the plan')
    await answer([{ type: 'delta', text: 'It has three parts.' }, { type: 'done' }])
    expect(texts()).toHaveLength(2)
    kbNewConversation.mockClear()
    await click(host.querySelector('.ai-project-chat-button'))
    await click(host.querySelector('.ai-project-row-new'))
    expect(bridge.newChat).toHaveBeenCalledTimes(2)
    expect(texts()).toHaveLength(0)
    // main may forget what the chat before had read
    expect(kbNewConversation).toHaveBeenCalledTimes(1)
  })

  it('opens a chat the settings or an editor sent here, with other editors’ tools as one line', async () => {
    await renderPanel()
    kbNewConversation.mockClear()
    await act(async () => {
      for (const listener of openChatListeners) listener({ projectId: 'p1', chatId: 'old-chat' })
      await settle()
    })
    expect(bridge.openChat).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p1', chatId: 'old-chat' }),
    )
    expect(texts()[0]).toContain('What did we spend on paper?')
    expect(texts()[1]).toContain('About 120,000 won.')
    expect(host.querySelector('.ai-project-tool-summary')!.textContent).toContain('plan.docx')
    // a saved chat is no new conversation: what was read in this tab still counts
    expect(kbNewConversation).not.toHaveBeenCalled()
    // the reopened chat is the model's history for the next question
    await ask('And on ink?')
    expect(JSON.stringify(lastRequest().messages)).toContain('About 120,000 won.')
  })

  it('shows a message another window recorded in the same chat', async () => {
    await renderPanel()
    await act(async () => {
      for (const listener of appendedListeners) {
        listener({
          projectId: 'p1',
          chatId: 'chat-1',
          message: {
            seq: 7,
            ts: '2026-10-30T00:00:00.000Z',
            role: 'user',
            text: 'Asked in the word editor',
            editor: 'docs',
            origin: 'me',
          },
        })
      }
      await settle()
    })
    expect(texts()).toEqual([expect.stringContaining('Asked in the word editor')])
  })

  it('records a question card call with its input and output', async () => {
    await renderPanel()
    await ask('Plan the parents evening')
    await answer([
      { type: 'tool-call', toolCall: { id: 'q1', name: 'ask_questions', input: QUESTION_SURFACE } },
      { type: 'done' },
    ])
    const card = host.querySelector<HTMLElement>('[data-testid="ai-question-card"]')
    expect(card?.dataset.status).toBe('open')
    const evening = Array.from(host.querySelectorAll<HTMLButtonElement>('.ai-qcard-opt')).find(
      (button) => button.textContent?.includes('Evening'),
    )
    await click(evening)
    await click(host.querySelector('.ai-qcard-btn-primary'))
    await answer([{ type: 'delta', text: 'An evening plan.' }, { type: 'done' }])
    const record = bridge.appendChat.mock.calls.at(-1)![0] as AppendProjectChatArgs
    const question = record.tools?.find((tool) => tool.name === 'ask_questions')
    expect(question).toBeDefined()
    expect(JSON.parse(question!.input!)).toEqual(QUESTION_SURFACE)
    expect(JSON.parse(question!.output!)).toMatchObject({
      action: { name: 'submit', context: { answers: { when: ['evening'] } } },
    })
  })

  it('draws a reopened chat question call and question block read-only', async () => {
    const output = JSON.stringify({
      version: '1.0',
      action: {
        name: 'submit',
        surfaceId: 'evening',
        sourceComponentId: 'root',
        timestamp: '2026-11-24T09:00:00.000Z',
        context: { answers: { when: ['morning'] }, decideForMe: [] },
      },
    })
    bridge.openChat.mockImplementationOnce(async (args: ProjectChatRef) => ({
      status: 'ok',
      info: { title: 'Parents evening' },
      foreign: false,
      chatId: args.chatId,
      messages: [
        { seq: 1, ts: '2026-11-24T09:00:00.000Z', role: 'user', text: 'Plan it', editor: 'home' },
        {
          seq: 2,
          ts: '2026-11-24T09:00:01.000Z',
          role: 'assistant',
          text: `Before I start.\n<a2ui-json>${JSON.stringify([QUESTION_SURFACE])}</a2ui-json>`,
          editor: 'home',
          tools: [
            {
              name: 'ask_questions',
              summary: 'When is it?',
              input: JSON.stringify(QUESTION_SURFACE),
              output,
            },
          ],
        },
      ],
    }))
    await renderPanel()
    await act(async () => {
      for (const listener of openChatListeners) listener({ projectId: 'p1', chatId: 'old-chat' })
      await settle()
    })
    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="ai-question-card"]'))
    expect(cards).toHaveLength(2)
    expect(cards[0]!.textContent).toContain('When is it?')
    expect(cards[0]!.textContent).toContain('Morning')
    expect(cards[1]!.dataset.status).toBe('read-only')
    expect(host.querySelectorAll('.ai-qcard-btn-primary')).toHaveLength(0)
    expect(host.textContent).not.toContain('a2ui-json')
    // the question call is a card, not a tool badge
    expect(host.querySelectorAll('.kb-ask-tool-note')).toHaveLength(0)
  })
})

describe('kb-ask-project helpers', () => {
  it('opens the knowledge scope as before without a project, and with the project otherwise', async () => {
    const api = { kbOpenScope: vi.fn(async () => 's') }
    expect(await openAskScope(api, null, null)).toBeUndefined()
    expect(api.kbOpenScope).not.toHaveBeenCalled()
    await openAskScope(api, 'A', null)
    expect(api.kbOpenScope).toHaveBeenLastCalledWith('A')
    await openAskScope(api, null, 'p1')
    expect(api.kbOpenScope).toHaveBeenLastCalledWith({ group: null, projectId: 'p1' })
  })

  it('tells a gone group from a gone project by main’s refusal', () => {
    const ipc = (message: string) =>
      new Error(`Error invoking remote method 'kb:open-scope': Error: ${message}`)
    expect(askScopeFailure(ipc(KB_GROUP_EMPTY), null)).toBe('group-gone')
    expect(askScopeFailure(ipc(KB_GROUP_EMPTY), 'p1')).toBe('group-gone')
    expect(askScopeFailure(ipc(PROJECT_UNAVAILABLE), 'p1')).toBe('project-missing')
  })

  it('keeps the number of a proposal and nothing else of it', () => {
    const call = {
      id: '1',
      name: 'project_propose_shared',
      input: { changes: [{ name: 'Date', kind: 'date', value: '2027-03-21' }] },
    }
    const record = toolRecordOf(call, {
      output: 'Proposal card-1\nProposed values:\n- Date (date): 2027-03-21',
      summary: 'Proposed',
    })
    expect(record).toEqual({ name: call.name, summary: 'Proposed', output: 'Proposal card-1' })
    const refused = toolRecordOf(call, {
      output: 'Nothing was proposed. The value of "Date" cannot be read.',
      summary: 'Could not propose',
      isError: true,
    })
    expect(refused).toEqual({ name: call.name, summary: 'Could not propose', isError: true })
    expect(storedProposals([record, refused, record])).toEqual(['card-1', 'card-1'])
    expect(storedProposals(undefined)).toEqual([])
    // the card stands for the one that went through
    expect(
      storedToolNotes([record, refused], { search: '', read: '', create: '' }).map((n) => n.label),
    ).toEqual(['Could not propose'])
  })

  it('keeps a tool’s output only for the remember tool', () => {
    const call = (name: string) => ({ id: '1', name, input: {} })
    expect(
      toolRecordOf(call('project_read'), { output: 'secret text', summary: 'Read: a.docx' }),
    ).toEqual({ name: 'project_read', summary: 'Read: a.docx' })
    expect(
      toolRecordOf(call('read_knowledge_file'), { output: 'secret text', summary: 'Read' }),
    ).toEqual({ name: 'read_knowledge_file', summary: 'Read' })
    expect(
      toolRecordOf(call('project_remember'), {
        output: 'Memory updated: {"op":"add","text":"x"}',
        summary: 'Remembered: x',
      }),
    ).toMatchObject({ output: 'Memory updated: {"op":"add","text":"x"}' })
  })

  it('shows stored tool records the way they showed when they ran', () => {
    const labels = { search: 'Searched', read: 'Read', create: 'Created' }
    expect(
      storedToolNotes(
        [
          { name: 'search_knowledge_base', summary: 'x' },
          { name: 'project_search', summary: 'Searched the project: plan' },
          { name: 'project_remember', summary: 'Remembered: x' },
          { name: 'use_skill', summary: 'Used the lease skill' },
          { name: 'read_skill_file', summary: 'ignored' },
        ],
        labels,
      ),
    ).toEqual([
      { label: 'Searched', kind: 'search' },
      { label: 'Searched the project: plan', kind: 'search' },
      { label: 'Used the lease skill', kind: 'skill' },
    ])
  })
})

describe('the panel names its project (first-use fixes)', () => {
  const placeholder = () => host.querySelector<HTMLTextAreaElement>('textarea')!.placeholder

  it('says the project in the first line and the input hint, also under a new name', async () => {
    await renderPanel()
    expect(placeholder()).toBe(
      kbAskProjectText('en', 'askProjectStarsPlaceholder', { name: PROJECT.name }),
    )
    await renderPanel({ project: { ...PROJECT, name: 'Yearbook' } })
    expect(host.querySelector('.kb-ask-hint')!.textContent).toBe(
      kbAskProjectText('en', 'askProjectIntro', { name: 'Yearbook' }),
    )
    // the chat goes on: only the name is another
    expect(bridge.newChat).toHaveBeenCalledTimes(1)
  })

  it('leaves the star count out with a project and nothing starred', async () => {
    starred = []
    await renderPanel()
    expect(host.querySelector('.kb-ask-headbar')).toBeNull()
    expect(placeholder()).toBe(
      kbAskProjectText('en', 'askProjectPlaceholder', { name: PROJECT.name }),
    )
  })
})

/** the source of one function of a panel, from its opening line to its closing brace */
function panelSection(file: string, start: string, end = '\n  }\n'): string {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const at = src.indexOf(start)
  if (at < 0) throw new Error(`${start} not found in ${file}`)
  return src.slice(at, src.indexOf(end, at))
}

describe('AI question: question cards follow the conversation (a2ui spec 4)', () => {
  it('switching chats drops the cards of the chat left and resets the one-card limit', () => {
    const opened = panelSection('../src/renderer/src/KbAskPanel.tsx', 'const showOpenedChat = ')
    expect(opened.match(/inlineQuestions\.resetConversation\(\)/g)).toHaveLength(1)
  })
})

describe('a run that began ends', () => {
  const stop = () => click(host.querySelector('.ai-stop-btn'))
  const unmount = () =>
    act(async () => {
      root.unmount()
      await settle()
    })
  const openAnother = () =>
    act(async () => {
      for (const listener of openChatListeners) listener({ projectId: 'p1', chatId: 'old-chat' })
      await settle()
    })
  /** the next project context waits until the returned function is called */
  const holdContext = () => {
    let release!: () => void
    contextGate = new Promise<void>((resolve) => (release = resolve))
    return () =>
      act(async () => {
        contextGate = null
        release()
        await settle()
      })
  }

  it.each([
    ['stop', stop],
    ['another chat', openAnother],
    ['an error', () => answer([{ type: 'error', error: 'refused' }])],
    ['the panel going away', unmount],
  ])('with %s', async (_name, end) => {
    await renderPanel()
    await ask('What changed?')
    expect(aiStream).toHaveBeenCalledTimes(1)
    expect(told.at(-1)).toBe(true)
    await end()
    expect(told.at(-1)).toBe(false)
  })

  it.each([
    ['stop', stop],
    ['another chat', openAnother],
    ['the panel going away', unmount],
  ])('a question still being prepared never starts after %s', async (_name, end) => {
    await renderPanel()
    const release = holdContext()
    await ask('What changed?')
    expect(told.at(-1)).toBe(true)
    await end()
    expect(told.at(-1)).toBe(false)
    await release()
    expect(aiStream).not.toHaveBeenCalled()
    expect(told.at(-1)).toBe(false)
  })

  it('a question whose panel went away before its context was asked for tells nothing', async () => {
    let opened!: (scope: string) => void
    kbOpenScope.mockImplementation(() => new Promise<string>((resolve) => (opened = resolve)))
    await renderPanel()
    await ask('What changed?')
    await unmount()
    await act(async () => {
      opened('kb-scope-1')
      await settle()
    })
    expect(told.filter(Boolean)).toHaveLength(0)
    expect(kbCloseScope).toHaveBeenCalledWith('kb-scope-1')
  })

  it('a stopped question does not end the one asked after it, nor close its scope', async () => {
    await renderPanel()
    const release = holdContext()
    await ask('What changed?')
    await stop()
    contextGate = null
    await ask('What is new?')
    expect(aiStream).toHaveBeenCalledTimes(1)
    await release()
    expect(told.at(-1)).toBe(true)
    expect(kbCloseScope).toHaveBeenCalledTimes(1)
  })
})
