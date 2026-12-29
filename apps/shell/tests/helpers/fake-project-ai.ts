import { vi } from 'vitest'
import { defaultAiSettings } from '@genoffice/ai-provider'
import type { AiSettings, AiStreamChunk, AiStreamRequest } from '@genoffice/ai-provider'
import type { SubscriptionStatusMap } from '@genoffice/ai-provider/browser'
import type {
  ProjectChatAppendedEvent,
  ProjectChatMessage,
  ProjectChatRef,
  ProjectNotice,
  ProjectScreenSection,
} from '@genoffice/project-store'
import type { UiLanguage } from '../../src/shared/home-api'

/** What the AI panel of a project's tab asks its page for, without a provider behind it */

export const READY: SubscriptionStatusMap = {
  'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
  codex: { provider: 'codex', state: 'signed-out', meteredAccepted: false },
}

/** `window.aiOffice` for the panel: requests are recorded, `answer` replies to the last one */
export function fakeAiOffice(
  settings: AiSettings = { ...defaultAiSettings(), subscriptionNoticeSeen: true },
) {
  let listeners: Array<(chunk: AiStreamChunk) => void> = []
  const language = new Set<(lang: UiLanguage) => void>()
  const api = {
    settings,
    aiGetSettings: vi.fn(async () => api.settings),
    getAiSettings: vi.fn(async () => api.settings),
    setAiSettings: vi.fn(async (next: AiSettings) => {
      api.settings = next
    }),
    aiStream: vi.fn(async (_request: AiStreamRequest) => undefined),
    aiStreamCancel: vi.fn(async (_requestId: string) => undefined),
    onAiStream: (listener: (chunk: AiStreamChunk) => void) => {
      listeners.push(listener)
      return () => {
        listeners = listeners.filter((each) => each !== listener)
      }
    },
    answer: (chunk: Omit<AiStreamChunk, 'requestId'>) => {
      const { requestId } = api.aiStream.mock.calls.at(-1)![0]
      for (const listener of [...listeners]) listener({ requestId, ...chunk })
    },
    kbList: vi.fn(async () => []),
    kbOpenScope: vi.fn(async (_scope: unknown) => 'kb-scope'),
    kbCloseScope: vi.fn(async () => undefined),
    starredGroups: vi.fn(async () => []),
    openPath: vi.fn(async (_path: string) => undefined),
    openAiModelSettings: vi.fn(async () => undefined),
    setAiPanelPrefs: vi.fn(async (patch: object) => patch),
    onLanguageChanged: (listener: (lang: UiLanguage) => void) => {
      language.add(listener)
      return () => language.delete(listener)
    },
    switchLanguage: (lang: UiLanguage) => {
      for (const listener of language) listener(lang)
    },
  }
  return api
}

export function fakeSubscription(statuses: SubscriptionStatusMap = READY) {
  return {
    statuses: vi.fn(async () => statuses),
    recheck: vi.fn(async () => statuses),
    onChanged: () => () => undefined,
  }
}

/** The project folder calls of the chat and of one request, to be spread over a folder bridge */
export function fakeChatBridge(projectId: string) {
  const openChat = new Set<(ref: ProjectChatRef) => void>()
  const openScreen = new Set<
    (event: { projectId: string; section?: ProjectScreenSection }) => void
  >()
  const appended = new Set<(event: ProjectChatAppendedEvent) => void>()
  let chats = 0
  let messages = 0
  const fake = {
    /** what the next requests bring up */
    notices: [] as ProjectNotice[],
    /** what an opened chat holds */
    kept: [
      { seq: 1, ts: 't', role: 'user', text: 'An old question', editor: 'home', origin: 'me' },
      { seq: 2, ts: 't', role: 'assistant', text: 'Its answer', editor: 'home', origin: 'me' },
    ] as ProjectChatMessage[],
    /** the app or another window writes into a chat */
    write: (chatId: string, message: Pick<ProjectChatMessage, 'role' | 'text' | 'tools'>) => {
      const written = { ...message, seq: 100 + ++messages, ts: 't', editor: 'home', origin: 'me' }
      const event = { projectId, chatId, message: written as ProjectChatMessage }
      for (const listener of appended) listener(event)
    },
    /** what main was told of runs */
    runs: [] as boolean[],
    showChat: (chatId: string) => {
      for (const listener of openChat) listener({ projectId, chatId })
    },
    showScreen: (section?: ProjectScreenSection, id = projectId) => {
      for (const listener of openScreen)
        listener({ projectId: id, ...(section ? { section } : {}) })
    },
    getSelection: vi.fn(async () => ({ projectId, initialChatId: null })),
    setSelection: vi.fn(async () => ({ projectId, initialChatId: null })),
    listChats: vi.fn(async () => ({ chats: [], legacy: null })),
    newChat: vi.fn(async () => ({ chatId: `chat-${++chats}` })),
    openChat: vi.fn(async ({ chatId }: ProjectChatRef) => ({
      status: 'ok' as const,
      info: { title: 'Asked at home' },
      foreign: false,
      chatId,
      messages: fake.kept,
    })),
    appendChat: vi.fn(async (args: object) => ({
      status: 'saved' as const,
      message: { ...args, seq: 100 + ++messages, ts: 't', editor: 'home', origin: 'me' },
    })),
    noteRun: vi.fn(async ({ active }: { active: boolean }) => {
      fake.runs.push(active)
    }),
    readContext: vi.fn(async () => ({
      status: 'ok' as const,
      context: {
        projectId,
        name: 'Spring workshop',
        trust: 'use' as const,
        instructions: null,
        memory: null,
        files: [],
        filesOmitted: 0,
        canRemember: true,
        notices: fake.notices,
      },
    })),
    openScope: vi.fn(async () => 'scope'),
    closeScope: vi.fn(async () => undefined),
    listFiles: vi.fn(async () => ({ files: [], total: 0 })),
    search: vi.fn(async () => ({ hits: [], total: 0 })),
    read: vi.fn(async () => ({ status: 'ok', text: '', offset: 0, totalChars: 0 })),
    remember: vi.fn(async () => ({ status: 'refused' })),
    onChatMessageAppended: (listener: (event: ProjectChatAppendedEvent) => void) => {
      appended.add(listener)
      return () => appended.delete(listener)
    },
    onOpenChat: (listener: (ref: ProjectChatRef) => void) => {
      openChat.add(listener)
      return () => openChat.delete(listener)
    },
    onOpenProjectScreen: (listener: Parameters<typeof openScreen.add>[0]) => {
      openScreen.add(listener)
      return () => openScreen.delete(listener)
    },
  }
  return fake
}
