import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { keptAnswer, type AgentMessage, type KeptAgentMessage } from '@genoffice/agent-core'
import type {
  AppendProjectChatArgs,
  ChatMessage,
  LegacyDocumentChat,
  ProjectApi,
  ProjectChangedEvent,
  ProjectChatAppendedEvent,
  ProjectChatListItem,
  ProjectChatMessage,
  ProjectChatRef,
  ProjectEditor,
  ProjectFolderApi,
  ProjectId,
  ProjectMemoryEditResult,
  ProjectSelection,
  ProjectWriteResult,
  ToolActivity,
  UnregisteredProjectHint,
} from '@genoffice/project-store'
import type { WorkNote } from '@genoffice/project-store/work-api'
import {
  createProjectRun,
  forgetMemoryLine,
  memoryEntriesAfter,
  memoryLinesOf,
  windowProjectFolderBridge,
  type ProjectMemoryLine,
  type ProjectRun,
  type ProjectRunPrepared,
  type ProjectSkillBridge,
} from './project-skill'
import { endAlignMarks } from './align-marks'
import { isAppLine, workNoteOf } from './work-note'

/**
 * The chat side of project folders in one AI panel (spec 5.3): which chat
 * the panel shows, where its messages are recorded, and what another window
 * with the same chat open adds.
 *
 * With no project chosen (or no bridge) nothing here applies: `persist`
 * returns false and `newChat` returns false, and the panel keeps its
 * per-document chat exactly as before (spec 7.6). With a project chosen the
 * chat lives in the project folder; "earlier chats of this document" are
 * continued in the old per-document store (spec 5.3.4).
 *
 * The panel owns its transcript and its loop. This module tells it what to
 * show (`onOpen`, `onRemoteMessage`) and, right before each send, feeds the
 * other window's finished exchanges into the loop's history and prepares the
 * project skill's snapshot (`prepareSend`); `finishSend` ends the run.
 */

/** The bridge calls the chat uses (plus the skill's, for the run it shares) */
export type ProjectChatBridge = ProjectSkillBridge &
  Pick<
    ProjectFolderApi,
    | 'getSelection'
    | 'setSelection'
    | 'listChats'
    | 'newChat'
    | 'openChat'
    | 'appendChat'
    | 'renameChat'
    | 'deleteChat'
    | 'editMemory'
    | 'onChatMessageAppended'
    | 'onOpenChat'
  > & {
    /**
     * Adds this window's (just saved) document to a chat's `documents`
     * (spec 5.3.6). Not part of the bridge contract yet; called when present.
     */
    attachDocument?: ((args: ProjectChatRef) => Promise<ProjectWriteResult>) | undefined
    /** reads the chosen project's memory entries (`memoryEntries`); without it they stay unknown */
    getProjectDetail?: ProjectFolderApi['getProjectDetail'] | undefined
    /** the app wrote part of a project in some window: memory and chats read again */
    onProjectChanged?: ProjectFolderApi['onProjectChanged'] | undefined
    /** tells main an AI run starts or ended here; an older preload has no such call */
    noteRun?: ProjectFolderApi['noteRun'] | undefined
  }

/** The per-document chat store calls an earlier chat is continued with */
export type LegacyChatApi = Pick<ProjectApi, 'loadChat' | 'appendChat'>

/** The window's `projectApi` (the per-document chat store) when it carries the calls */
export function windowLegacyChatApi(): LegacyChatApi | null {
  const api = (globalThis as { projectApi?: Partial<LegacyChatApi> }).projectApi
  return typeof api?.loadChat === 'function' && typeof api.appendChat === 'function'
    ? (api as LegacyChatApi)
    : null
}

/** What the hook needs of the panel's AgentLoop */
export interface ProjectChatLoop {
  readonly busy: boolean
  appendHistory(messages: readonly KeptAgentMessage[]): number
}

/** One message as a panel shows it */
export interface ProjectChatEntry {
  seq: number
  ts: string
  role: 'user' | 'assistant'
  text: string
  /** the editor (or home) that wrote it */
  editor: ProjectEditor
  fileRef?: string
  /** tool records, only when this editor wrote them */
  tools?: ToolActivity[]
  /** tools another editor ran: shown as one line, never expanded (spec 5.3.2) */
  otherEditorTools?: { editor: ProjectEditor; fileRef?: string; count: number }
  /** "remembered / changed / removed" lines, whichever editor wrote them (spec 5.6) */
  memory: ProjectMemoryLine[]
  /**
   * The app wrote this line about documents handed over to it; the panel words it. A line of
   * a newer app has none and shows by its record in `tools`
   */
  work?: WorkNote
  attachments?: ChatMessage['attachments']
  scope?: ChatMessage['scope']
  skills?: ChatMessage['skills']
  /** whose answer it is, where that is known; the loop reads it */
  ai?: ChatMessage['ai']
}

/** The chat a panel shows now */
export type ProjectActiveChat =
  | {
      kind: 'project'
      projectId: ProjectId
      chatId: ProjectId
      /** '' until the first message titles it */
      title: string
      /** written by another install ("other PC") */
      foreign: boolean
      /** no file yet: the first assistant reply creates it */
      isNew: boolean
    }
  /** this document's chat from before project folders, continued in the old store */
  | { kind: 'legacy'; legacy: LegacyDocumentChat }

/** What the panel shows after a chat was opened or the project changed */
export type ProjectChatOpened =
  | ({
      kind: 'project'
      entries: ProjectChatEntry[]
      /** role, text and whose answer: what the loop gets (`loop.reset()` then `loop.restore(model)`) */
      model: KeptAgentMessage[]
    } & Omit<Extract<ProjectActiveChat, { kind: 'project' }>, 'kind'>)
  | {
      kind: 'legacy'
      legacy: LegacyDocumentChat
      entries: ProjectChatEntry[]
      model: KeptAgentMessage[]
    }
  /** "no project" was chosen: show this document's per-document chat as before */
  | { kind: 'document' }

/** One message to record (main fills seq, time, editor, origin and the chat info) */
export type ProjectChatRecord = Omit<AppendProjectChatArgs, 'projectId' | 'chatId'>

export interface ProjectChatState {
  /** this window has the project folder bridge */
  available: boolean
  /** the window's selection is known (until then messages go the old way) */
  ready: boolean
  /** the chosen project; null: no project */
  projectId: ProjectId | null
  /** the document sits under an unregistered project folder: offer "[use]" */
  hint: UnregisteredProjectHint | null
  chat: ProjectActiveChat | null
  /** this project's chats for the [chat ▾] list, newest first */
  chats: ProjectChatListItem[]
  /** "earlier chats of this document" */
  legacy: LegacyDocumentChat | null
  /** `.ieumoffice/` cannot be written: chats and memory are not saved (spec 5.7) */
  unwritable: boolean
  /**
   * The chosen project's memory entries as last read, kept current as the app
   * writes them (any window). A "remembered" line whose entry is no longer
   * here reads "removed" (`memoryLineGone`). Null while unknown.
   */
  memoryEntries: readonly string[] | null
}

export interface ProjectChatOptions {
  /** the editor this panel belongs to ('home' for a project's own tab, and for home itself) */
  editor: ProjectEditor
  /** tests inject one; the default is the window's `projectFolderApi` */
  bridge?: ProjectChatBridge | null | undefined
  /** tests inject one; the default is the window's `projectApi` */
  legacyApi?: LegacyChatApi | null | undefined
  /** the panel's loop (it may not exist yet) */
  loop: () => ProjectChatLoop | null | undefined
  /** replace the transcript (and the loop's history) with this chat */
  onOpen: (opened: ProjectChatOpened) => void
  /** another window recorded a message in the open chat: show it now */
  onRemoteMessage?: ((entry: ProjectChatEntry) => void) | undefined
  /** most recent messages to load when a chat opens (default 200) */
  messageLimit?: number | undefined
  /**
   * Whether the document on screen hides something from AIs right now, saved or not (an
   * editor that can hide text). Asked at each send; a failure counts as yes.
   */
  hidesSomething?: (() => boolean | Promise<boolean>) | undefined
}

export interface ProjectChatController {
  readonly run: ProjectRun | null
  getState(): ProjectChatState
  subscribe(listener: () => void): () => void
  /** use the latest callbacks (the hook calls it every render) */
  update(options: ProjectChatOptions): void
  /** read the window's selection and open its chat; listen to main's events */
  start(): Promise<void>
  dispose(): void
  /** choose a project (null: "no project"); a different one starts a new chat (spec 5.3.5) */
  selectProject(projectId: ProjectId | null): Promise<void>
  /** open a chat of the chosen project */
  openChat(chatId: ProjectId): Promise<boolean>
  /** continue "earlier chats of this document" */
  openLegacy(): Promise<boolean>
  /** "New chat": true when a project chat was started; false leaves it to the panel (spec 5.3.7) */
  newChat(): Promise<boolean>
  refreshChats(): Promise<void>
  renameChat(chatId: ProjectId, title: string): Promise<ProjectWriteResult | null>
  deleteChat(chatId: ProjectId): Promise<ProjectWriteResult | null>
  /**
   * Record a message of the open chat. True: recorded here (project or earlier
   * chat). False: no project chat applies, use the per-document store as before.
   */
  persist(record: ProjectChatRecord): boolean
  /** resolves when every record handed to `persist` so far was written (or failed) */
  settled(): Promise<void>
  /**
   * Right before a send: tell main that a run starts, feed the other window's finished
   * exchanges into the loop, then read the project context and open the run scope.
   */
  prepareSend(): Promise<ProjectRunPrepared>
  /**
   * After the run (done, stopped or failed): tell main it ended, close the run scope, feed
   * what arrived meanwhile.
   */
  finishSend(): Promise<void>
  /** the document was saved (first save, save as): chat and choice stay (spec 5.3.6) */
  documentSaved(): Promise<void>
  /** "[remove]" on a memory line; the memory entries are read again after it */
  forgetMemory(line: ProjectMemoryLine): Promise<ProjectMemoryEditResult | null>
  /** read the chosen project's memory entries again */
  refreshMemory(): Promise<void>
  /**
   * A write into the chosen project failed outside the chat records (a
   * consolidation, its undo): chats and memory are not saved from now on and
   * `project_remember` is left out (spec 5.7).
   */
  markUnwritable(): void
}

const DEFAULT_MESSAGE_LIMIT = 200

function entryOf(
  m: ChatMessage & { editor?: ProjectEditor },
  editor: ProjectEditor,
): ProjectChatEntry {
  const by = m.editor ?? editor
  const own = by === editor
  const work = own ? workNoteOf(m.tools) : null
  const tools = work ? [] : (m.tools ?? [])
  return {
    seq: m.seq,
    ts: m.ts,
    role: m.role,
    text: m.text,
    editor: by,
    ...(m.fileRef ? { fileRef: m.fileRef } : {}),
    ...(own && tools.length > 0 ? { tools } : {}),
    ...(!own && tools.length > 0
      ? {
          otherEditorTools: {
            editor: by,
            ...(m.fileRef ? { fileRef: m.fileRef } : {}),
            count: tools.length,
          },
        }
      : {}),
    memory: memoryLinesOf(tools),
    ...(work ? { work } : {}),
    ...(m.attachments ? { attachments: m.attachments } : {}),
    ...(m.scope ? { scope: m.scope } : {}),
    ...(m.skills ? { skills: m.skills } : {}),
    ...(m.ai ? { ai: m.ai } : {}),
  }
}

/** the skill's calls of a bridge, each still called on the bridge itself */
function pickSkillBridge(bridge: ProjectSkillBridge): ProjectSkillBridge {
  return {
    readContext: (args) => bridge.readContext(args),
    openScope: (args) => bridge.openScope(args),
    closeScope: (args) => bridge.closeScope(args),
    listFiles: (args) => bridge.listFiles(args),
    search: (args) => bridge.search(args),
    read: (args) => bridge.read(args),
    remember: (args) => bridge.remember(args),
  }
}

/**
 * The conversation as a model gets it: without the app's own lines, and with a reply the app
 * wrote later joined to the reply before it, since some servers refuse two in a row.
 */
function modelOf(messages: readonly ChatMessage[]): KeptAgentMessage[] {
  const model: { role: 'user' | 'assistant'; text: string; ai?: ChatMessage['ai'] }[] = []
  for (const message of messages) {
    if (isAppLine(message)) continue
    const { role, text } = message
    const last = model.at(-1)
    if (role === 'assistant' && last?.role === 'assistant') {
      last.text = [last.text, text].filter(Boolean).join('\n\n')
      // joined text is Solar's only when both parts are
      if (message.ai !== 'solar') delete last.ai
    } else model.push(message.ai ? { role, text, ai: message.ai } : { role, text })
  }
  return model
}

const INITIAL_STATE: ProjectChatState = {
  available: false,
  ready: false,
  projectId: null,
  hint: null,
  chat: null,
  chats: [],
  legacy: null,
  unwritable: false,
  memoryEntries: null,
}

/** The chat logic without React (the hook wraps it; tests drive it directly) */
export function createProjectChatController(initial: ProjectChatOptions): ProjectChatController {
  let options = initial
  const bridge: ProjectChatBridge | null =
    options.bridge !== undefined ? options.bridge : windowProjectFolderBridge()
  const legacyApi = options.legacyApi !== undefined ? options.legacyApi : windowLegacyChatApi()
  let state: ProjectChatState = { ...INITIAL_STATE, available: !!bridge }
  const listeners = new Set<() => void>()
  const setState = (patch: Partial<ProjectChatState>) => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }

  /** bumped by every chat switch; work that awaited across one is dropped */
  let epoch = 0
  /** seqs of the open chat already shown (own records and opened messages) */
  let known = new Set<number>()
  /** another window's question still waiting for its answer */
  let pendingUser: AgentMessage | null = null
  /** another window's finished exchanges, not yet in the loop */
  let modelQueue: KeptAgentMessage[] = []
  /** records are written one after another, in the order they were handed over */
  let writes: Promise<void> = Promise.resolve()
  let unsubscribe: Array<() => void> = []
  /** `start` read the window's selection (or gave way to a later choice) */
  let started = false
  /** bumped by every start and dispose: only the latest start finishes */
  let startToken = 0
  /** an "open this chat" that came before the selection was known */
  let deferredOpen: ProjectChatRef | null = null

  const markUnwritable = () => {
    if (!state.unwritable) setState({ unwritable: true })
    run?.markUnwritable()
  }

  /** bumped by every memory read and by every project change: only the latest read lands */
  let memorySeq = 0

  const refreshMemory = async (): Promise<void> => {
    const mine = ++memorySeq
    const projectId = state.projectId
    if (!bridge || !projectId || typeof bridge.getProjectDetail !== 'function') {
      if (state.memoryEntries !== null) setState({ memoryEntries: null })
      return
    }
    let entries: readonly string[] | null
    try {
      entries = (await bridge.getProjectDetail({ projectId })).memoryEntries
    } catch {
      entries = null
    }
    if (mine !== memorySeq || state.projectId !== projectId) return
    setState({ memoryEntries: entries })
  }

  /** a memory change this window just made: shown at once, before the next read lands */
  const applyMemoryChange = (result: ProjectMemoryEditResult): void => {
    if (result.status !== 'ok' || !state.memoryEntries) return
    setState({ memoryEntries: memoryEntriesAfter(state.memoryEntries, result.change) })
  }

  /** the tools' bridge: the same calls, with a remembered entry shown at once */
  const runBridge: ProjectSkillBridge | null = bridge
    ? {
        ...pickSkillBridge(bridge),
        remember: async (args) => {
          const result = await bridge.remember(args)
          applyMemoryChange(result)
          return result
        },
      }
    : null

  const run = runBridge
    ? createProjectRun({
        bridge: runBridge,
        projectId: () => state.projectId,
        onUnwritable: () => {
          if (!state.unwritable) setState({ unwritable: true })
        },
        hidesSomething: () => options.hidesSomething?.(),
      })
    : null

  let running = false
  let disposed = false
  /** main keeps the app from changing a document while an AI works in its window */
  const noteRun = (active: boolean) => {
    // a cancelled loop still ends its run after the panel went, when the window may
    // already have another panel with a run of its own
    if (disposed) return
    running = active
    void Promise.resolve(bridge?.noteRun?.({ active })).catch(() => undefined)
  }

  const resetTracking = (messages: readonly ChatMessage[] = []) => {
    known = new Set(messages.map((m) => m.seq))
    const last = messages.filter((m) => !isAppLine(m)).at(-1)
    pendingUser = last?.role === 'user' ? { role: 'user', text: last.text } : null
    modelQueue = []
  }

  const flush = () => {
    if (modelQueue.length === 0) return
    const loop = options.loop()
    if (!loop || loop.busy) return
    const batch = modelQueue
    modelQueue = []
    loop.appendHistory(batch)
  }

  const refreshChats = async () => {
    const projectId = state.projectId
    if (!bridge || !projectId) return
    let listed
    try {
      listed = await bridge.listChats({ projectId })
    } catch {
      return
    }
    if (state.projectId !== projectId) return
    const chat = state.chat
    const title =
      chat?.kind === 'project' ? listed.chats.find((c) => c.id === chat.chatId)?.title : undefined
    setState({
      chats: listed.chats,
      legacy: listed.legacy,
      ...(chat?.kind === 'project' && title !== undefined && title !== chat.title
        ? { chat: { ...chat, title } }
        : {}),
    })
  }

  const startNewChat = async (projectId: ProjectId, mine: number): Promise<boolean> => {
    if (!bridge) return false
    let chatId: ProjectId
    try {
      chatId = (await bridge.newChat({ projectId })).chatId
    } catch {
      return false
    }
    if (mine !== epoch) return false
    resetTracking()
    const chat = {
      kind: 'project' as const,
      projectId,
      chatId,
      title: '',
      foreign: false,
      isNew: true,
    }
    setState({ chat })
    options.onOpen({ ...chat, entries: [], model: [] })
    void refreshChats()
    return true
  }

  const openProjectChat = async (
    projectId: ProjectId,
    chatId: ProjectId,
    mine: number,
  ): Promise<boolean> => {
    if (!bridge) return false
    let opened
    try {
      opened = await bridge.openChat({
        projectId,
        chatId,
        limit: options.messageLimit ?? DEFAULT_MESSAGE_LIMIT,
      })
    } catch {
      opened = { status: 'not-found' as const }
    }
    if (mine !== epoch) return false
    if (opened.status !== 'ok') {
      await startNewChat(projectId, mine)
      return false
    }
    const messages: ProjectChatMessage[] = opened.messages
    resetTracking(messages)
    const chat = {
      kind: 'project' as const,
      projectId,
      chatId,
      title: opened.info.title,
      foreign: opened.foreign,
      isNew: false,
    }
    setState({ chat })
    options.onOpen({
      ...chat,
      entries: messages.map((m) => entryOf(m, options.editor)),
      model: modelOf(messages),
    })
    void refreshChats()
    return true
  }

  /** set the selection; with `openChatId`, open that chat instead of starting a new one */
  const choose = async (projectId: ProjectId | null, openChatId?: ProjectId): Promise<void> => {
    if (!bridge) return
    const mine = ++epoch
    let selection: ProjectSelection
    try {
      selection = await bridge.setSelection({ projectId })
    } catch {
      return
    }
    if (mine !== epoch) return
    resetTracking()
    setState({
      projectId: selection.projectId,
      hint: selection.unregisteredProjectHint ?? null,
      chat: null,
      chats: [],
      legacy: null,
      unwritable: false,
      memoryEntries: null,
    })
    void refreshMemory()
    if (!selection.projectId) {
      options.onOpen({ kind: 'document' })
      return
    }
    if (openChatId && selection.projectId === projectId) {
      await openProjectChat(selection.projectId, openChatId, mine)
    } else {
      await startNewChat(selection.projectId, mine)
    }
  }

  const onAppended = (event: ProjectChatAppendedEvent) => {
    const chat = state.chat
    if (chat?.kind !== 'project') return
    if (event.projectId !== chat.projectId || event.chatId !== chat.chatId) return
    const message = event.message
    if (known.has(message.seq)) return
    known.add(message.seq)
    options.onRemoteMessage?.(entryOf(message, options.editor))
    if (isAppLine(message)) {
      // for the person only
    } else if (message.role === 'user') {
      pendingUser = { role: 'user', text: message.text }
    } else if (pendingUser) {
      modelQueue.push(pendingUser, keptAnswer(message))
      pendingUser = null
    } else if (message.text) {
      // the answer main writes once all documents are done has no question of its own
      modelQueue.push(keptAnswer(message))
    }
    void refreshChats()
  }

  const onProjectChanged = (event: ProjectChangedEvent) => {
    if (!event || event.projectId !== state.projectId) return
    if (event.part === 'memory') void refreshMemory()
    else if (event.part === 'chats') void refreshChats()
  }

  const onOpenChat = (event: ProjectChatRef) => {
    // the start's own selection would overwrite it: open it once that is known
    if (!started) {
      deferredOpen = event
      return
    }
    if (event.projectId === state.projectId) {
      void controller.openChat(event.chatId)
    } else {
      void choose(event.projectId, event.chatId)
    }
  }

  const controller: ProjectChatController = {
    run,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    update(next) {
      options = next
    },
    async start() {
      disposed = false
      if (!bridge) {
        setState({ ready: true })
        return
      }
      for (const off of unsubscribe) off()
      unsubscribe = [bridge.onChatMessageAppended(onAppended), bridge.onOpenChat(onOpenChat)]
      if (typeof bridge.onProjectChanged === 'function') {
        unsubscribe.push(bridge.onProjectChanged(onProjectChanged))
      }
      const mine = ++epoch
      const token = ++startToken
      started = false
      const finishStart = () => {
        if (token !== startToken) return
        started = true
        setState({ ready: true })
        const open = deferredOpen
        deferredOpen = null
        if (open) onOpenChat(open)
      }
      let selection: ProjectSelection
      try {
        selection = await bridge.getSelection()
      } catch {
        selection = { projectId: null, initialChatId: null }
      }
      // a choice made meanwhile wins over the start's selection
      if (mine !== epoch) return finishStart()
      setState({ projectId: selection.projectId, hint: selection.unregisteredProjectHint ?? null })
      void refreshMemory()
      if (selection.projectId) {
        if (selection.initialChatId) {
          await openProjectChat(selection.projectId, selection.initialChatId, mine)
        } else {
          await startNewChat(selection.projectId, mine)
        }
      }
      finishStart()
    },
    dispose() {
      startToken++
      started = false
      deferredOpen = null
      epoch++
      for (const off of unsubscribe) off()
      unsubscribe = []
      if (running) noteRun(false)
      disposed = true
      void run?.finish()
    },
    async selectProject(projectId) {
      if (!bridge || projectId === state.projectId) return
      await choose(projectId)
    },
    async openChat(chatId) {
      const projectId = state.projectId
      if (!projectId) return false
      return openProjectChat(projectId, chatId, ++epoch)
    },
    async openLegacy() {
      const legacy = state.legacy
      if (!legacy || !legacyApi) return false
      const mine = ++epoch
      let messages: ChatMessage[]
      try {
        messages = await legacyApi.loadChat({
          projectId: legacy.projectId,
          chatId: legacy.chatId,
          limit: options.messageLimit ?? DEFAULT_MESSAGE_LIMIT,
        })
      } catch {
        return false
      }
      if (mine !== epoch) return false
      resetTracking()
      setState({ chat: { kind: 'legacy', legacy } })
      options.onOpen({
        kind: 'legacy',
        legacy,
        entries: messages.map((m) => entryOf(m, options.editor)),
        model: modelOf(messages),
      })
      return true
    },
    async newChat() {
      const projectId = state.projectId
      if (!bridge || !projectId) return false
      return startNewChat(projectId, ++epoch)
    },
    refreshChats,
    async renameChat(chatId, title) {
      const projectId = state.projectId
      if (!bridge || !projectId) return null
      const result = await bridge.renameChat({ projectId, chatId, title })
      if (result.status === 'unwritable') markUnwritable()
      await refreshChats()
      return result
    },
    async deleteChat(chatId) {
      const projectId = state.projectId
      if (!bridge || !projectId) return null
      const result = await bridge.deleteChat({ projectId, chatId })
      if (result.status === 'unwritable') markUnwritable()
      const chat = state.chat
      if (result.status === 'ok' && chat?.kind === 'project' && chat.chatId === chatId) {
        await startNewChat(projectId, ++epoch)
      }
      await refreshChats()
      return result
    },
    persist(record) {
      if (!state.ready) return false
      const chat = state.chat
      if (!chat) return false
      if (chat.kind === 'legacy') {
        if (!legacyApi) return false
        const { legacy } = chat
        writes = writes.then(() =>
          legacyApi
            .appendChat({ ...record, projectId: legacy.projectId, chatId: legacy.chatId })
            .catch(() => undefined),
        )
        return true
      }
      if (!bridge) return false
      const ref = { projectId: chat.projectId, chatId: chat.chatId }
      writes = writes.then(async () => {
        try {
          const result = await bridge.appendChat({ ...record, ...ref })
          if (result.status === 'unwritable') {
            markUnwritable()
            return
          }
          known.add(result.message.seq)
          if (record.role === 'assistant' && result.status === 'saved') {
            const now = state.chat
            if (now?.kind === 'project' && now.chatId === ref.chatId && now.isNew) {
              setState({ chat: { ...now, isNew: false } })
            }
            void refreshChats()
          }
        } catch {
          // the message is not saved: say so (spec 7.9) instead of dropping it silently
          markUnwritable()
        }
      })
      return true
    },
    settled: () => writes,
    async prepareSend() {
      endAlignMarks()
      noteRun(true)
      flush()
      if (!run) return { status: 'none' }
      return run.prepare()
    },
    async finishSend() {
      noteRun(false)
      await run?.finish()
      flush()
    },
    async documentSaved() {
      const chat = state.chat
      if (!bridge?.attachDocument || chat?.kind !== 'project') return
      await writes
      try {
        const result = await bridge.attachDocument({
          projectId: chat.projectId,
          chatId: chat.chatId,
        })
        if (result.status === 'unwritable') markUnwritable()
      } catch {
        markUnwritable()
      }
    },
    async forgetMemory(line) {
      const projectId = state.projectId
      if (!bridge || !projectId) return null
      const result = await forgetMemoryLine(bridge, projectId, line)
      if (result.status === 'refused' && result.reason === 'unwritable') markUnwritable()
      if (state.projectId === projectId) {
        // gone either way: removed now, or already gone before the click
        if (result.status === 'ok') applyMemoryChange(result)
        void refreshMemory()
      }
      return result
    },
    refreshMemory,
    markUnwritable() {
      if (state.projectId) markUnwritable()
    },
  }
  return controller
}

/** The hook's answer: the state to render plus the controller's actions */
export type ProjectChat = ProjectChatState &
  Omit<ProjectChatController, 'getState' | 'subscribe' | 'update' | 'start' | 'dispose'>

/**
 * The project chat of an AI panel; see `createProjectChatController`. The
 * bridge and the per-document store are read once, when the panel mounts.
 */
export function useProjectChat(options: ProjectChatOptions): ProjectChat {
  const ref = useRef<ProjectChatController | null>(null)
  if (!ref.current) ref.current = createProjectChatController(options)
  const controller = ref.current
  controller.update(options)
  useEffect(() => {
    void controller.start()
    return () => controller.dispose()
  }, [controller])
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const actions = useMemo(
    () => ({
      run: controller.run,
      selectProject: controller.selectProject,
      openChat: controller.openChat,
      openLegacy: controller.openLegacy,
      newChat: controller.newChat,
      refreshChats: controller.refreshChats,
      renameChat: controller.renameChat,
      deleteChat: controller.deleteChat,
      persist: controller.persist,
      settled: controller.settled,
      prepareSend: controller.prepareSend,
      finishSend: controller.finishSend,
      documentSaved: controller.documentSaved,
      forgetMemory: controller.forgetMemory,
      refreshMemory: controller.refreshMemory,
      markUnwritable: controller.markUnwritable,
    }),
    [controller],
  )
  return { ...state, ...actions }
}
