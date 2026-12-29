import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The project folder attached to the slides AI panel (spec 5), with the loop
// mocked: the test sees what the composed skill offers at the moment `run` is
// called, and plays the loop's events back. No provider is ever reached.

const agentHarness = vi.hoisted(() => ({
  events: null as null | {
    onDone?: (result: { text: string; cancelled: boolean; turnLimit: boolean }) => void
    onError?: (error: string) => void
  },
  skill: null as null | { systemPrompt: string; tools: Array<{ name: string }> },
  /** what the skill offered when each run started */
  runs: [] as Array<{ instruction: unknown; prompt: string; tools: string[] }>,
  /** true: the loop is busy from `run` until its end or a reset, as the real one is */
  hold: false,
  reset: vi.fn(),
  restore: vi.fn(),
}))

vi.mock('@genoffice/agent-core', async () => {
  const actual =
    await vi.importActual<typeof import('@genoffice/agent-core')>('@genoffice/agent-core')
  return {
    ...actual,
    AgentLoop: class MockAgentLoop {
      busy = false
      messages = []

      constructor(options: {
        events?: typeof agentHarness.events
        skill?: typeof agentHarness.skill
      }) {
        agentHarness.events = options.events ?? null
        agentHarness.skill = options.skill ?? null
      }

      run(instruction: unknown) {
        const skill = agentHarness.skill!
        agentHarness.runs.push({
          instruction,
          prompt: skill.systemPrompt,
          tools: skill.tools.map((t) => t.name),
        })
        this.busy = agentHarness.hold
      }

      cancel() {
        if (!this.busy) return
        this.busy = false
        agentHarness.events!.onDone?.({ text: '', cancelled: true, turnLimit: false })
      }

      reset() {
        this.busy = false
        agentHarness.reset()
      }

      restore(...args: unknown[]) {
        agentHarness.restore(...args)
      }

      appendHistory() {
        return 0
      }
    },
  }
})

vi.mock('../src/renderer/ai/transport', () => ({
  createElectronTransport: () => ({}),
}))

// react-konva's node entry requires the native 'canvas' package; these tests do not draw.
vi.mock('react-konva', () => {
  const stub = () => null
  return {
    Stage: stub,
    Layer: stub,
    Rect: stub,
    Group: stub,
    Transformer: stub,
    Line: stub,
    Arrow: stub,
    Text: stub,
    Ellipse: stub,
    Image: stub,
    Path: stub,
    Circle: stub,
    Arc: stub,
  }
})

import { AiPanel } from '../src/renderer/ai/AiPanel'
import { AI_PROVIDERS, type AiSettings } from '../src/shared/ipc'
import {
  installDocumentChatStore,
  installProjectFolderBridge,
  projectMessage,
  removeProjectFolderBridge,
} from './helpers/project-folder-fake'

const settings: AiSettings = {
  provider: 'anthropic',
  providers: Object.fromEntries(
    // a key provider that can run: the panel starts nothing while no provider is connected
    AI_PROVIDERS.map((provider) => [
      provider.id,
      { apiKey: provider.id === 'anthropic' ? 'test-key' : '', model: provider.defaultModel },
    ]),
  ) as AiSettings['providers'],
}

const mounted: Array<{ root: Root; container: HTMLElement }> = []

function panelProps(overrides: Record<string, unknown> = {}) {
  return {
    slides: [],
    current: 0,
    selectedIds: [],
    images: new Map<string, HTMLImageElement>(),
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 960,
    settings,
    open: true,
    onExpand: () => {},
    onCollapse: () => {},
    ...overrides,
  }
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function mountPanel(overrides: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(createElement(AiPanel, panelProps(overrides))))
  mounted.push({ root, container })
  await settle()
  return { root, container }
}

async function send(container: HTMLElement, text: string) {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[data-slides-ai-input]')!
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setValue.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => {
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
  })
  await settle()
}

async function finishRun(text: string) {
  await act(async () => {
    agentHarness.events!.onDone?.({ text, cancelled: false, turnLimit: false })
  })
  await settle()
}

/** the header's "New chat" button sits right before the collapse button */
const newChatButton = (container: HTMLElement) =>
  container.querySelector('.ai-panel-header-actions .ai-panel-collapse')!
    .previousElementSibling as HTMLButtonElement

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  agentHarness.events = null
  agentHarness.skill = null
  agentHarness.runs = []
  agentHarness.hold = false
  agentHarness.reset.mockReset()
  agentHarness.restore.mockReset()
  Object.defineProperty(window, 'slidesApi', {
    configurable: true,
    value: {
      beginHistoryBatch: vi.fn(async () => false),
      endHistoryBatch: vi.fn(async () => null),
      aiLogRunFailure: vi.fn(async () => undefined),
      setAiPanelPrefs: vi.fn(async () => ({})),
    },
  })
  Object.defineProperty(window, 'desktop', {
    configurable: true,
    value: { readAttachmentImage: vi.fn(async () => ({ ok: false })) },
  })
})

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  removeProjectFolderBridge()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('slides AI panel: project folder', () => {
  it('puts the picker under the input box and records no project as before', async () => {
    const store = installDocumentChatStore()
    const fake = installProjectFolderBridge()
    const { container } = await mountPanel({ currentFilePath: 'C:/work/deck.pptx' })

    expect(
      container.querySelector('.ai-composer > .ai-input-below .ai-project-chip'),
    ).not.toBeNull()
    expect(container.querySelector('.ai-panel-header .ai-project-chat-button')).toBeNull()

    await send(container, 'tighten the titles')
    expect(agentHarness.runs).toHaveLength(1)
    // the project skill is composed in, and adds nothing without a project
    expect(agentHarness.runs[0]!.prompt).not.toContain('## Project folder')
    expect(agentHarness.runs[0]!.tools).not.toContain('project_list_files')
    await finishRun('done')
    expect(store.appendChat.mock.calls.map(([m]) => m.role)).toEqual(['user', 'assistant'])
    expect(fake.bridge.appendChat).not.toHaveBeenCalled()
    expect(fake.bridge.readContext).not.toHaveBeenCalled()

    act(() => newChatButton(container).click())
    await settle()
    expect(fake.bridge.newChat).not.toHaveBeenCalled()
    expect(container.querySelector('.ai-msg-user')).toBeNull()
  })

  it('with a project: the context is ready when the run starts and the chat goes to the folder', async () => {
    const store = installDocumentChatStore()
    const fake = installProjectFolderBridge({
      selection: { projectId: 'p1', initialChatId: null },
      context: { notices: [{ kind: 'instructions-changed', files: ['instructions'] }] },
    })
    const { container } = await mountPanel({ currentFilePath: 'C:/work/report/deck.pptx' })
    expect(container.querySelector('.ai-panel-header .ai-project-chat-button')).not.toBeNull()

    const release = fake.holdReadContext()
    await send(container, 'tighten the titles')
    expect(fake.bridge.readContext).toHaveBeenCalledWith({ projectId: 'p1', hiding: false })
    expect(agentHarness.runs).toHaveLength(0)
    release()
    await settle()
    expect(agentHarness.runs).toHaveLength(1)
    expect(agentHarness.runs[0]!.prompt).toContain('## Project folder')
    expect(agentHarness.runs[0]!.prompt).toContain('Write in short bullet points.')
    expect(agentHarness.runs[0]!.tools).toEqual(
      expect.arrayContaining(['project_list_files', 'project_search', 'project_read']),
    )
    expect(
      container.querySelector('.ai-project-notice[data-notice="instructions-changed"]'),
    ).not.toBeNull()

    await finishRun('titles tightened')
    expect(fake.appended.map((m) => [m.chatId, m.role, m.text])).toEqual([
      ['new1', 'user', 'tighten the titles'],
      ['new1', 'assistant', 'titles tightened'],
    ])
    expect(store.appendChat).not.toHaveBeenCalled()
    expect(fake.order).toContain('closeScope')

    act(() => newChatButton(container).click())
    await settle()
    expect(fake.bridge.newChat).toHaveBeenCalledTimes(2)
    expect(container.querySelector('.ai-msg-user')).toBeNull()
  })

  it('opens the chat main chose into the transcript and the loop', async () => {
    installDocumentChatStore()
    installProjectFolderBridge({
      selection: { projectId: 'p1', initialChatId: 'c3' },
      chats: {
        c3: [
          projectMessage({ seq: 1, role: 'user', text: 'make a deck', editor: 'docs' }),
          projectMessage({
            seq: 2,
            role: 'assistant',
            text: 'made',
            editor: 'docs',
            fileRef: 'brief.docx',
            tools: [{ name: 'docs_edit', summary: 'edited' }],
          }),
        ],
      },
    })
    const { container } = await mountPanel({ currentFilePath: 'C:/work/report/deck.pptx' })
    expect(container.querySelector('.ai-msg-historic')?.textContent).toContain('make a deck')
    expect(container.querySelector('.ai-project-tool-summary')?.textContent).toContain('brief.docx')
    expect(agentHarness.restore).toHaveBeenCalledWith([
      { role: 'user', text: 'make a deck' },
      { role: 'assistant', text: 'made' },
    ])
  })
})

describe('slides AI panel: a run that began ends', () => {
  const project = { selection: { projectId: 'p1', initialChatId: null } }

  /** the bridge, with what main was told: true when a run starts, false when it ends */
  function installBridge() {
    installDocumentChatStore()
    const fake = installProjectFolderBridge(project)
    const told: boolean[] = []
    let openChat: ((ref: { projectId: string; chatId: string }) => void) | null = null
    Object.assign(fake.bridge, {
      noteRun: async ({ active }: { active: boolean }) => void told.push(active),
      onOpenChat: (listener: typeof openChat) => {
        openChat = listener
        return () => undefined
      },
    })
    return { fake, told, openAnother: () => openChat!({ projectId: 'p1', chatId: 'other' }) }
  }

  const slidesApi = () =>
    window.slidesApi as unknown as Record<string, ReturnType<typeof vi.fn<() => Promise<unknown>>>>

  async function startHeldRun() {
    const bridge = installBridge()
    slidesApi().beginHistoryBatch!.mockResolvedValue(true)
    const panel = await mountPanel()
    agentHarness.hold = true
    await send(panel.container, 'tighten the titles')
    expect(agentHarness.runs).toHaveLength(1)
    expect(bridge.told.at(-1)).toBe(true)
    return { ...bridge, ...panel }
  }

  const stop = (container: HTMLElement) =>
    container.querySelector<HTMLButtonElement>('.ai-stop-btn')!.click()

  it.each(['new chat', 'another chat', 'stop', 'error', 'unmount'])('ends with %s', async (how) => {
    const run = await startHeldRun()
    await act(async () => {
      if (how === 'new chat') newChatButton(run.container).click()
      if (how === 'another chat') run.openAnother()
      if (how === 'stop') stop(run.container)
      if (how === 'error') agentHarness.events!.onError!('refused')
      if (how === 'unmount') run.root.unmount()
    })
    await settle()
    expect(run.told.at(-1)).toBe(false)
    // its undo batch closes with it, once
    expect(slidesApi().endHistoryBatch).toHaveBeenCalledTimes(1)
    if (how === 'unmount') {
      mounted.splice(0)
      expect(agentHarness.reset).toHaveBeenCalled()
    }
  })

  it.each(['new chat', 'unmount'])(
    'a request still being prepared never starts after %s',
    async (how) => {
      const { fake, told } = installBridge()
      slidesApi().beginHistoryBatch!.mockResolvedValue(true)
      const { container, root } = await mountPanel()
      const release = fake.holdReadContext()
      await send(container, 'tighten the titles')
      expect(told.at(-1)).toBe(true)
      act(() => (how === 'unmount' ? root.unmount() : newChatButton(container).click()))
      await settle()
      expect(told.at(-1)).toBe(false)
      release()
      await settle()
      expect(agentHarness.runs).toHaveLength(0)
      expect(told.at(-1)).toBe(false)
      expect(slidesApi().endHistoryBatch).toHaveBeenCalledTimes(1)
      if (how === 'unmount') mounted.splice(0)
    },
  )

  it('a dropped request does not end the one made after it', async () => {
    const { fake, told } = installBridge()
    const { container } = await mountPanel()
    const release = fake.holdReadContext()
    await send(container, 'tighten the titles')
    act(() => newChatButton(container).click())
    await settle()
    agentHarness.hold = true
    await send(container, 'shorten the notes')
    release()
    await settle()
    expect(agentHarness.runs.map((run) => run.instruction)).toEqual(['shorten the notes'])
    expect(told.at(-1)).toBe(true)
  })

  it('a request made while the panel starts is not dropped by the project chat that opens', async () => {
    const { fake } = installBridge()
    let answer!: () => void
    fake.bridge.getSelection.mockImplementation(async () => {
      await new Promise<void>((resolve) => (answer = resolve))
      return { projectId: 'p1', initialChatId: null }
    })
    let ready!: () => void
    const onBeforeRun = () => new Promise<void>((resolve) => (ready = resolve))
    const { container } = await mountPanel({
      preset: { text: 'make a deck', nonce: 1, autoRun: true },
      onBeforeRun,
    })
    await act(async () => answer())
    await settle()
    await act(async () => ready())
    await settle()
    expect(agentHarness.runs).toHaveLength(1)
    expect(container.querySelector('.ai-msg-user')?.textContent).toContain('make a deck')
  })
})

describe('slides AI panel: whether the deck hides something', () => {
  const shape = (redact?: string) => ({
    type: 'text',
    sourceId: 'a',
    x: 0,
    y: 0,
    w: 100,
    h: 20,
    text: { lines: [{ runs: [{ text: 'Kim', ...(redact ? { redact } : {}) }] }] },
  })
  const deck = (...nodes: unknown[]) => ({
    slides: [{ widthPx: 960, heightPx: 540, scale: 1, nodes }],
  })

  it('looks at the slides on screen at each send', async () => {
    installDocumentChatStore()
    const fake = installProjectFolderBridge({ selection: { projectId: 'p1', initialChatId: null } })
    const { container, root } = await mountPanel(deck(shape()))
    const said = () =>
      fake.bridge.readContext.mock.calls.map(([args]) => (args as { hiding?: boolean }).hiding)
    await send(container, 'one')
    await finishRun('done')
    // hidden and not saved
    act(() => root.render(createElement(AiPanel, panelProps(deck(shape('name'))))))
    await send(container, 'two')
    await finishRun('done')
    act(() => root.render(createElement(AiPanel, panelProps(deck(shape())))))
    await send(container, 'three')
    expect(said()).toEqual([false, true, false])
  })

  it('says yes when the slides cannot be read', async () => {
    installDocumentChatStore()
    const fake = installProjectFolderBridge({ selection: { projectId: 'p1', initialChatId: null } })
    const broken = shape()
    const { container } = await mountPanel(deck(broken))
    const lines = broken.text.lines
    Object.defineProperty(broken.text, 'lines', {
      get: () => {
        // the panel's own reading of the deck is left alone: only the check for marks fails
        if (new Error().stack!.includes('hidesSomething')) throw new Error('no slide')
        return lines
      },
    })
    await send(container, 'one')
    expect(fake.bridge.readContext).toHaveBeenCalledWith({ projectId: 'p1', hiding: true })
  })
})
