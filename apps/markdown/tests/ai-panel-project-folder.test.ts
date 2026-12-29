import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  normalizeAiSettings,
  type AiSettings,
  type SubscriptionStatusMap,
} from '@genoffice/ai-provider/browser'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { AiPanel, type MarkdownAiDeps } from '../src/renderer/ai/AiPanel'
import { SelectiveEscapeMarkdown } from '../src/renderer/editor/markdownEscape'
import { Redaction } from '../src/renderer/editor/Redaction'
import {
  installDocumentChatStore,
  installProjectFolderBridge,
  projectMessage,
  removeProjectFolderBridge,
} from './helpers/project-folder-fake'

// The project folder attached to the markdown AI panel (spec 5), against fake
// bridges. No provider is ever called: the fake `aiStream` only records the
// request and the test plays the main process's chunks back.

interface StreamRequest {
  requestId: string
  system: string
  tools: Array<{ name: string }>
}

type Chunk = Record<string, unknown> & { type: string }

const READY = {
  'claude-code': { provider: 'claude-code', state: 'ready', meteredAccepted: false },
  codex: { provider: 'codex', state: 'not-installed', meteredAccepted: false },
} as SubscriptionStatusMap

function installEditorBridge() {
  const settings: AiSettings = { ...normalizeAiSettings(undefined), subscriptionNoticeSeen: true }
  const streamListeners = new Set<(chunk: Chunk) => void>()
  const requests: StreamRequest[] = []
  const api = {
    getAiSettings: vi.fn(async () => settings),
    setAiSettings: vi.fn(async () => {}),
    onAiSettingsChanged: () => () => {},
    openAiModelSettings: vi.fn(async () => {}),
    setAiPanelPrefs: vi.fn(async () => ({})),
    aiStream: vi.fn(async (request: StreamRequest) => {
      requests.push(request)
    }),
    // a stopped request reports its end, as main does
    aiStreamCancel: vi.fn(async (requestId: string) => {
      for (const listener of [...streamListeners]) listener({ requestId, type: 'done' })
    }),
    onAiStream: (listener: (chunk: Chunk) => void) => {
      streamListeners.add(listener)
      return () => streamListeners.delete(listener)
    },
    aiSubscription: {
      statuses: vi.fn(async () => READY),
      recheck: vi.fn(async () => READY),
      login: vi.fn(async () => ({ ok: true })),
      install: vi.fn(async () => ({ ok: true })),
      setMeteredAccepted: vi.fn(async () => ({ ok: true, statuses: READY })),
      onChanged: vi.fn(() => () => {}),
      openInstallHelp: vi.fn(async () => {}),
    },
    aiToolCapabilities: vi.fn(async () => ({ imageGeneration: { available: false } })),
  }
  Object.defineProperty(window, 'markdownApi', { configurable: true, value: api })
  return {
    api,
    requests,
    /** the reply to the last request: one text delta, then done */
    reply: (text: string) => {
      const requestId = requests.at(-1)!.requestId
      for (const listener of [...streamListeners]) {
        listener({ requestId, type: 'delta', text })
        listener({ requestId, type: 'done' })
      }
    },
    /** the last request fails before its first word */
    fail: (error: string) => {
      const requestId = requests.at(-1)!.requestId
      for (const listener of [...streamListeners]) listener({ requestId, type: 'error', error })
    },
  }
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function mountPanel(
  filePath: string | null = null,
  props: Partial<ComponentProps<typeof AiPanel>> = {},
  getEditor: MarkdownAiDeps['getEditor'] = () => null,
): Promise<HTMLElement> {
  const deps: MarkdownAiDeps = {
    getEditor,
    getFrontmatter: () => '',
    setFrontmatter: () => {},
    getSnapshot: () => ({ body: '', frontmatter: '' }),
    restoreSnapshot: () => {},
    onRunDone: () => {},
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(AiPanel, { deps, filePath, onCollapse: () => {}, ...props })))
  mounted.push({ root, container })
  await settle()
  return container
}

async function sendMessage(container: HTMLElement, text: string): Promise<void> {
  const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(textarea, text)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => container.querySelector<HTMLButtonElement>('.ai-send-btn')!.click())
  await settle()
}

/** the header's "New chat" button sits right before the collapse button */
const newChatButton = (container: HTMLElement) =>
  container.querySelector('.ai-panel-header-actions .ai-panel-collapse')!
    .previousElementSibling as HTMLButtonElement

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
})

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  removeProjectFolderBridge()
  vi.unstubAllGlobals()
})

describe('markdown AI panel: project folder', () => {
  it('without the bridge shows no picker and keeps the per-document chat', async () => {
    const editor = installEditorBridge()
    const store = installDocumentChatStore()
    const container = await mountPanel()
    expect(container.querySelector('.ai-input-below')).toBeNull()
    await sendMessage(container, 'hello')
    expect(editor.requests[0]!.system).not.toContain('## Project folder')
    expect(store.appendChat).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'doc-project', chatId: 'doc-chat', role: 'user' }),
    )
  })

  it('puts the picker under the input box and records no project as before', async () => {
    const editor = installEditorBridge()
    const store = installDocumentChatStore()
    const fake = installProjectFolderBridge()
    const container = await mountPanel()

    const below = container.querySelector('.ai-composer .ai-input-below')
    expect(below?.querySelector('.ai-project-chip')).not.toBeNull()
    // no project: no chat menu in the header
    expect(container.querySelector('.ai-panel-header .ai-project-chat-button')).toBeNull()

    await sendMessage(container, 'hello')
    act(() => editor.reply('hi there'))
    await settle()
    // the per-document store gets both messages; nothing goes to the project folder
    expect(store.appendChat).toHaveBeenCalledTimes(2)
    expect(fake.bridge.appendChat).not.toHaveBeenCalled()
    expect(fake.bridge.readContext).not.toHaveBeenCalled()
    // the project skill is in the list but adds nothing without a project
    expect(editor.requests[0]!.system).not.toContain('## Project folder')
    expect(editor.requests[0]!.tools.map((t) => t.name)).not.toContain('project_list_files')

    // "New chat" stays today's reset: no project chat is made
    act(() => newChatButton(container)!.click())
    await settle()
    expect(fake.bridge.newChat).not.toHaveBeenCalled()
    expect(container.querySelector('.ai-msg-user')).toBeNull()
  })

  it('with a project: prepares the context before the run and records into the folder', async () => {
    const editor = installEditorBridge()
    const store = installDocumentChatStore()
    const fake = installProjectFolderBridge({
      selection: { projectId: 'p1', initialChatId: null },
      context: { notices: [{ kind: 'memory-changed' }] },
    })
    const container = await mountPanel('C:/work/report/notes.md')
    expect(fake.bridge.newChat).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.ai-panel-header .ai-project-chat-button')).not.toBeNull()

    const release = fake.holdReadContext()
    await sendMessage(container, 'summarize')
    // the run waits for the project context
    // no editor to look at: it may hide something
    expect(fake.bridge.readContext).toHaveBeenCalledWith({ projectId: 'p1', hiding: true })
    expect(editor.api.aiStream).not.toHaveBeenCalled()
    release()
    await settle()
    expect(editor.api.aiStream).toHaveBeenCalledTimes(1)
    expect(fake.order.slice(0, 2)).toEqual(['readContext', 'openScope'])

    const request = editor.requests[0]!
    expect(request.system).toContain('## Project folder')
    expect(request.system).toContain('Write in short bullet points.')
    expect(request.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'project_list_files',
        'project_search',
        'project_read',
        'project_remember',
      ]),
    )
    // the notice the context carried shows in the panel
    expect(
      container.querySelector('.ai-project-notice[data-notice="memory-changed"]'),
    ).not.toBeNull()

    act(() => editor.reply('done'))
    await settle()
    expect(fake.appended.map((m) => [m.chatId, m.role, m.text])).toEqual([
      ['new1', 'user', 'summarize'],
      ['new1', 'assistant', 'done'],
    ])
    expect(store.appendChat).not.toHaveBeenCalled()
    expect(fake.order).toContain('closeScope')

    // "New chat" starts a new project chat and clears the transcript
    act(() => newChatButton(container)!.click())
    await settle()
    expect(fake.bridge.newChat).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.ai-msg-user')).toBeNull()
  })

  it('opens the chat main chose, with memory lines and another editor’s tools as one line', async () => {
    installEditorBridge()
    installDocumentChatStore()
    const fake = installProjectFolderBridge({
      selection: { projectId: 'p1', initialChatId: 'c7' },
      chats: {
        c7: [
          projectMessage({ seq: 1, role: 'user', text: 'plan it', editor: 'hwp' }),
          projectMessage({
            seq: 2,
            role: 'assistant',
            text: 'planned',
            editor: 'hwp',
            fileRef: 'reports/plan.hwp',
            tools: [
              { name: 'hwp_edit', summary: 'edited' },
              {
                name: 'project_remember',
                summary: 'remembered',
                output: 'Memory updated: {"op":"add","text":"Due Friday (2026-10-29)"}',
              },
            ],
          }),
        ],
      },
    })
    const container = await mountPanel('C:/work/report/notes.md')
    expect(fake.bridge.openChat).toHaveBeenCalledWith({ projectId: 'p1', chatId: 'c7', limit: 200 })
    expect(container.querySelector('.ai-msg-user')?.textContent).toContain('plan it')
    expect(container.querySelector('.ai-project-tool-summary')?.textContent).toContain('plan.hwp')
    const memory = container.querySelector('.ai-project-event[data-memory-op="add"]')
    expect(memory?.textContent).toContain('Due Friday')

    // [Remove] takes the entry out of memory.md
    act(() => memory!.querySelector<HTMLButtonElement>('.ai-project-link')!.click())
    await settle()
    expect(fake.bridge.editMemory).toHaveBeenCalledWith({
      projectId: 'p1',
      change: { op: 'remove', text: 'Due Friday (2026-10-29)' },
    })
  })

  it('shows another window’s messages and tells main about the first save', async () => {
    installEditorBridge()
    installDocumentChatStore()
    const fake = installProjectFolderBridge({ selection: { projectId: 'p1', initialChatId: null } })
    const deps: MarkdownAiDeps = {
      getEditor: () => null,
      getFrontmatter: () => '',
      setFrontmatter: () => {},
      getSnapshot: () => ({ body: '', frontmatter: '' }),
      restoreSnapshot: () => {},
      onRunDone: () => {},
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const render = (filePath: string | null) =>
      act(() => root.render(createElement(AiPanel, { deps, filePath, onCollapse: () => {} })))
    render(null)
    mounted.push({ root, container })
    await settle()

    act(() =>
      fake.emitAppended({
        projectId: 'p1',
        chatId: 'new1',
        message: projectMessage({ seq: 50, role: 'user', text: 'from the other window' }),
      }),
    )
    await settle()
    expect(container.querySelector('.ai-msg-user')?.textContent).toContain('from the other window')

    render('C:/work/report/new.md')
    await settle()
    expect(fake.bridge.attachDocument).toHaveBeenCalledWith({ projectId: 'p1', chatId: 'new1' })
  })
})

describe('markdown AI panel: a run that began ends', () => {
  /** the bridges, with what main was told: true when a run starts, false when it ends */
  function installBridges() {
    installDocumentChatStore()
    const editor = installEditorBridge()
    const fake = installProjectFolderBridge({ selection: { projectId: 'p1', initialChatId: null } })
    const told: boolean[] = []
    let openChat: ((ref: { projectId: string; chatId: string }) => void) | null = null
    Object.assign(fake.bridge, {
      noteRun: async ({ active }: { active: boolean }) => void told.push(active),
      onOpenChat: (listener: typeof openChat) => {
        openChat = listener
        return () => undefined
      },
    })
    return { editor, fake, told, openAnother: () => openChat!({ projectId: 'p1', chatId: 'x' }) }
  }

  const unmountLast = () => mounted.pop()!.root.unmount()

  it.each(['new chat', 'another chat', 'stop', 'error', 'unmount'])('ends with %s', async (how) => {
    const { editor, told, openAnother } = installBridges()
    const container = await mountPanel()
    await sendMessage(container, 'summarize')
    expect(editor.requests).toHaveLength(1)
    expect(told.at(-1)).toBe(true)
    await act(async () => {
      if (how === 'new chat') newChatButton(container).click()
      if (how === 'another chat') openAnother()
      if (how === 'stop') container.querySelector<HTMLButtonElement>('.ai-stop-btn')!.click()
      if (how === 'error') editor.fail('refused')
      if (how === 'unmount') unmountLast()
    })
    await settle()
    expect(told.at(-1)).toBe(false)
  })

  it.each(['new chat', 'unmount'])(
    'a request still being prepared never starts after %s',
    async (how) => {
      const { editor, fake, told } = installBridges()
      const container = await mountPanel()
      const release = fake.holdReadContext()
      await sendMessage(container, 'summarize')
      expect(told.at(-1)).toBe(true)
      act(() => (how === 'unmount' ? unmountLast() : newChatButton(container).click()))
      release()
      await settle()
      expect(editor.requests).toHaveLength(0)
      expect(told.at(-1)).toBe(false)
    },
  )

  it('a dropped request does not end the one made after it', async () => {
    const { editor, fake, told } = installBridges()
    const container = await mountPanel()
    const release = fake.holdReadContext()
    await sendMessage(container, 'summarize')
    act(() => newChatButton(container).click())
    await settle()
    await sendMessage(container, 'translate')
    release()
    await settle()
    expect(editor.requests).toHaveLength(1)
    expect(told.at(-1)).toBe(true)
  })

  it('a request made while the panel starts is not dropped by the project chat that opens', async () => {
    const { editor, fake } = installBridges()
    const answers: (() => void)[] = []
    fake.bridge.getSelection.mockImplementation(async () => {
      await new Promise<void>((resolve) => answers.push(resolve))
      return { projectId: 'p1', initialChatId: null }
    })
    let settingsReady!: () => void
    const settings = await editor.api.getAiSettings()
    const container = await mountPanel()
    editor.api.getAiSettings.mockImplementation(async () => {
      await new Promise<void>((resolve) => (settingsReady = resolve))
      return settings
    })
    await sendMessage(container, 'make a plan')
    await act(async () => answers.forEach((answer) => answer()))
    await settle()
    await act(async () => settingsReady())
    await settle()
    expect(editor.requests).toHaveLength(1)
    expect(container.querySelector('.ai-msg-user')?.textContent).toContain('make a plan')
  })
})

describe('markdown AI panel: whether the document hides something', () => {
  /** what each send says about hiding */
  async function mountWith(
    filePath: string,
    getEditor: MarkdownAiDeps['getEditor'],
    props: Partial<ComponentProps<typeof AiPanel>> = {},
  ) {
    const editor = installEditorBridge()
    installDocumentChatStore()
    const fake = installProjectFolderBridge({ selection: { projectId: 'p1', initialChatId: null } })
    const container = await mountPanel(filePath, props, getEditor)
    return async () => {
      await sendMessage(container, 'summarize')
      act(() => editor.reply('done'))
      await settle()
      return (fake.bridge.readContext.mock.lastCall![0] as { hiding?: boolean }).hiding
    }
  }

  it('looks at the document as it stands at each send', async () => {
    const doc = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit, SelectiveEscapeMarkdown, Redaction],
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Kim called' }] }],
      },
    })
    const said = await mountWith('C:/work/report/notes.md', () => doc)
    expect(await said()).toBe(false)
    // hidden and not saved
    act(() => {
      doc.commands.setTextSelection({ from: 1, to: 4 })
      doc.commands.setRedaction('name')
    })
    expect(await said()).toBe(true)
    act(() => {
      doc.commands.setTextSelection({ from: 1, to: 4 })
      doc.commands.unsetRedaction()
    })
    expect(await said()).toBe(false)
    doc.destroy()
  })

  it('asks for the text of a file edited as source, and says yes when it cannot get it', async () => {
    const doc = new Editor({
      element: document.createElement('div'),
      extensions: [StarterKit, SelectiveEscapeMarkdown, Redaction],
    })
    const source = { marked: true }
    const templateDocument = {
      fileName: 'list.txt',
      title: 'list',
      bytes: async () => null,
      redacted: () => source.marked,
    }
    const said = await mountWith('C:/work/report/list.txt', () => doc, { templateDocument })
    expect(await said()).toBe(true)
    source.marked = false
    expect(await said()).toBe(false)

    const other = await mountWith('C:/work/report/list.json', () => doc, { templateDocument: null })
    expect(await other()).toBe(true)
    doc.destroy()
  })
})
