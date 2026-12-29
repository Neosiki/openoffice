// The Word AI panel with the project folder (spec 5): the project skill is in
// the loop's skill list, the project context is read before the run starts,
// messages go to the project chat (and to the document's own chat when no
// project is chosen), "new chat" starts a project chat, and the project chip
// sits on the row under the input. The model is a fake transport and the
// project folder a fake bridge; no provider and no folder is ever reached.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import type { AgentStreamCallbacks, AgentStreamRequest } from '@genoffice/agent-core'
import { defaultAiSettings, type AiSettings } from '@genoffice/ai-provider'
import { editorExtensions } from '../src/renderer/editor/extensions'
import { AiPanel } from '../src/renderer/ai/AiPanel'
import { t } from '../src/renderer/i18n/locale'
import { fakeProjectFolder, type FakeProjectFolder } from './fake-project-folder'

const model = vi.hoisted(() => ({
  calls: [] as string[],
  requests: [] as { system: string; tools: string[] }[],
  /** true: a request gets no answer until the test gives one (or the panel stops it) */
  hold: false,
  held: null as AgentStreamCallbacks | null,
}))

vi.mock('../src/renderer/ai/transport', () => ({
  createElectronTransport: () => ({
    stream: (request: AgentStreamRequest, callbacks: AgentStreamCallbacks) => {
      model.calls.push('stream')
      model.requests.push({ system: request.system, tools: request.tools.map((tool) => tool.name) })
      if (model.hold) {
        model.held = callbacks
        // a stopped stream reports its end, as the real transport does
        return { cancel: () => setTimeout(() => callbacks.onDone(), 0) }
      }
      setTimeout(() => {
        callbacks.onDelta('Done.')
        callbacks.onDone()
      }, 0)
      return { cancel: () => undefined }
    },
  }),
}))

/** a key provider the person chose: the send gate lets it run (the transport is fake) */
function keySettings(): AiSettings {
  const settings = defaultAiSettings()
  return {
    ...settings,
    provider: 'openai',
    providers: { ...settings.providers, openai: { apiKey: 'sk-test', model: 'some-model' } },
  }
}

/** the per-document chat store */
function projectApiStub() {
  return {
    resolveChat: vi.fn(async () => ({ projectId: 'doc-store', chatId: 'doc-chat' })),
    loadChat: vi.fn(async () => []),
    appendChat: vi.fn(async () => undefined),
    rebindChat: vi.fn(async () => null),
  }
}

function createEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: 0 },
          content: [{ type: 'text', text: 'EVs market research' }],
        },
      ],
    },
  })
}

let container: HTMLElement
let root: Root | null = null
let editor: Editor | null = null

beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
})

beforeEach(() => {
  model.calls.length = 0
  model.requests.length = 0
  model.hold = false
  model.held = null
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  editor?.destroy()
  editor = null
  container.remove()
  for (const key of ['projectApi', 'projectFolderApi']) {
    delete (window as unknown as Record<string, unknown>)[key]
  }
})

async function settle(turns = 10): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

async function mount(folder: FakeProjectFolder) {
  const projectApi = projectApiStub()
  Object.assign(window, { projectApi, projectFolderApi: folder.api })
  // the model's request follows the bridge calls in one log
  const readContext = folder.api.readContext
  folder.api.readContext = (args) => {
    model.calls.push('readContext')
    return readContext(args)
  }
  editor = createEditor()
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(AiPanel, { editor: editor!, blocks: [], settings: keySettings() }))
  })
  await settle()
  return projectApi
}

/** a starter fills the input; the send button sends it */
async function sendStarter(): Promise<void> {
  await act(async () => {
    container.querySelector<HTMLButtonElement>('.ai-starter')!.click()
  })
  await act(async () => {
    container.querySelector<HTMLButtonElement>('.ai-send-btn:not(.ai-stop-btn)')!.click()
  })
  await settle()
}

const newChatButton = () =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${t('aiNewChatTitle')}"]`)

describe('docs AI panel: project folder', () => {
  it('puts the project chip on the row under the input and the chat menu in the header', async () => {
    await mount(fakeProjectFolder('p1'))
    expect(container.querySelector('.ai-input-below .ai-project-chip')).not.toBeNull()
    expect(container.querySelector('.ai-panel-header .ai-project-chat-button')).not.toBeNull()
  })

  it('reads the project context before the run and sends the project skill with it', async () => {
    const folder = fakeProjectFolder('p1')
    const projectApi = await mount(folder)
    await sendStarter()

    expect(model.calls.indexOf('readContext')).toBeGreaterThanOrEqual(0)
    expect(model.calls.indexOf('readContext')).toBeLessThan(model.calls.indexOf('stream'))
    const request = model.requests[0]!
    expect(request.system).toContain('## Project folder')
    expect(request.system).toContain('Write in plain words.')
    expect(request.tools).toEqual(
      expect.arrayContaining(['project_list_files', 'project_search', 'project_read']),
    )
    expect(folder.calls).toContain('closeScope')
    expect(folder.appended.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(folder.appended[0]).toMatchObject({ projectId: 'p1', chatId: 'c1' })
    expect(projectApi.appendChat).not.toHaveBeenCalled()
    expect(container.querySelector('[data-notice="memory-long"]')).not.toBeNull()
  })

  it('keeps the document’s own chat when no project is chosen', async () => {
    const folder = fakeProjectFolder(null)
    const projectApi = await mount(folder)
    expect(container.querySelector('.ai-input-below .ai-project-chip')).not.toBeNull()
    expect(container.querySelector('.ai-project-chat-button')).toBeNull()
    await sendStarter()

    expect(folder.appended).toEqual([])
    expect(projectApi.appendChat).toHaveBeenCalledTimes(2)
    expect(projectApi.appendChat).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'doc-store', chatId: 'doc-chat', role: 'user' }),
    )
    const request = model.requests[0]!
    expect(request.system).not.toContain('## Project folder')
    expect(request.tools.some((name) => name.startsWith('project_'))).toBe(false)
  })

  it('"new chat" starts a new project chat when a project is chosen', async () => {
    const folder = fakeProjectFolder('p1')
    await mount(folder)
    await sendStarter()
    expect(folder.newChats).toEqual(['c1'])

    await act(async () => newChatButton()!.click())
    await settle()
    expect(folder.newChats).toEqual(['c1', 'c2'])
    expect(container.querySelectorAll('.ai-msg').length).toBe(0)
  })

  it('"new chat" without a project clears the chat as before', async () => {
    const folder = fakeProjectFolder(null)
    await mount(folder)
    await sendStarter()
    expect(container.querySelectorAll('.ai-msg').length).toBeGreaterThan(0)

    act(() => newChatButton()!.click())
    expect(container.querySelectorAll('.ai-msg').length).toBe(0)
    await settle()
    expect(folder.newChats).toEqual([])
  })
})

describe('docs AI panel: a run that began ends', () => {
  /** what main was told: true when a run starts, false when it ends */
  function watchRuns(folder: FakeProjectFolder) {
    const told: boolean[] = []
    let openChat: ((ref: { projectId: string; chatId: string }) => void) | null = null
    let release: (() => void) | null = null
    folder.api.noteRun = async ({ active }) => {
      told.push(active)
    }
    folder.api.onOpenChat = (listener) => {
      openChat = listener
      return () => undefined
    }
    return {
      told,
      openAnother: () => openChat!({ projectId: 'p1', chatId: 'other' }),
      /** the next project context waits for `release` */
      holdContext: () => {
        const read = folder.api.readContext
        folder.api.readContext = async (args) => {
          await new Promise<void>((resolve) => (release = resolve))
          return read(args)
        }
      },
      release: () => release!(),
    }
  }

  const stopButton = () => container.querySelector<HTMLButtonElement>('.ai-stop-btn')!

  async function startHeldRun(projectId: string | null = 'p1') {
    const folder = fakeProjectFolder(projectId)
    const runs = watchRuns(folder)
    await mount(folder)
    model.hold = true
    await sendStarter()
    expect(model.requests).toHaveLength(1)
    expect(runs.told.at(-1)).toBe(true)
    return runs
  }

  it.each([
    ['a new chat', () => newChatButton()!.click()],
    ['the stop button', () => stopButton().click()],
    ['an error before the first word', () => model.held!.onError('refused')],
    ['the panel going away', () => root!.unmount()],
  ])('ends with %s', async (name, end) => {
    const runs = await startHeldRun()
    await act(async () => end())
    await settle()
    expect(runs.told.at(-1)).toBe(false)
    if (name === 'the panel going away') root = null
  })

  it('ends when another chat opens, and without a project too', async () => {
    const runs = await startHeldRun()
    await act(async () => runs.openAnother())
    await settle()
    expect(runs.told.at(-1)).toBe(false)
  })

  it('ends with a new chat when no project is chosen', async () => {
    const runs = await startHeldRun(null)
    await act(async () => newChatButton()!.click())
    expect(runs.told.at(-1)).toBe(false)
  })

  it.each([
    ['a new chat', () => newChatButton()!.click()],
    ['the stop button', () => stopButton().click()],
    ['the panel going away', () => root!.unmount()],
  ])('a request still being prepared never starts after %s', async (name, end) => {
    const folder = fakeProjectFolder('p1')
    const runs = watchRuns(folder)
    await mount(folder)
    runs.holdContext()
    await sendStarter()
    expect(runs.told.at(-1)).toBe(true)
    await act(async () => end())
    await act(async () => runs.release())
    await settle()
    expect(model.requests).toHaveLength(0)
    expect(runs.told.at(-1)).toBe(false)
    if (name === 'the panel going away') root = null
  })

  it('a dropped request does not end the one made after it', async () => {
    const folder = fakeProjectFolder('p1')
    const runs = watchRuns(folder)
    await mount(folder)
    const read = folder.api.readContext
    runs.holdContext()
    await sendStarter()
    await act(async () => newChatButton()!.click())
    await settle()
    folder.api.readContext = read
    model.hold = true
    await sendStarter()
    await act(async () => runs.release())
    await settle()
    expect(model.requests).toHaveLength(1)
    expect(runs.told.at(-1)).toBe(true)
  })
})

describe('docs AI panel: whether the document hides something', () => {
  /** the `hiding` each send reported */
  function watchHiding(folder: FakeProjectFolder) {
    const said: (boolean | undefined)[] = []
    const read = folder.api.readContext
    folder.api.readContext = (args) => {
      said.push(args.hiding)
      return read(args)
    }
    return said
  }

  it('looks at the document as it stands at each send', async () => {
    const folder = fakeProjectFolder('p1')
    const said = watchHiding(folder)
    await mount(folder)
    await sendStarter()
    expect(said).toEqual([false])

    // hidden and not saved
    act(() => {
      editor!.commands.setTextSelection({ from: 1, to: 4 })
      editor!.commands.setRedaction('name')
    })
    await act(async () => newChatButton()!.click())
    await sendStarter()
    expect(said).toEqual([false, true])

    act(() => {
      editor!.commands.setTextSelection({ from: 1, to: 4 })
      editor!.commands.unsetRedaction()
    })
    await act(async () => newChatButton()!.click())
    await sendStarter()
    expect(said).toEqual([false, true, false])
  })

  it('says yes when the document cannot be looked at', async () => {
    const folder = fakeProjectFolder('p1')
    const said = watchHiding(folder)
    await mount(folder)
    // only while the panel looks for marks: everything else reads the document as before
    const doc = editor!.state.doc
    vi.spyOn(doc, 'rangeHasMark').mockImplementation(() => {
      throw new Error('no document')
    })
    await sendStarter()
    expect(said).toEqual([true])
  })
})
