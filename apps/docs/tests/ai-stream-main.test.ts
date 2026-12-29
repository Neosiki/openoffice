// @vitest-environment node
/**
 * One `ai:stream` request of a screen, end to end through docs main's
 * handlers: what the screen receives and in which order, which provider call
 * it becomes, and what ends it. Every editor in the suite sends its chat
 * through this handler. The provider is a fake: nothing here starts a real
 * CLI or reaches a network.
 */
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: { sender: FakeContents }, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'docs-test',
    getVersion: () => '0',
    on: () => {},
    once: () => {},
    whenReady: () => new Promise(() => {}),
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {},
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  WebContentsView: class {},
  clipboard: {},
  dialog: {},
  nativeImage: {},
  net: {},
  session: {},
  shell: {},
  webContents: { getAllWebContents: () => [], fromId: () => null },
}))

const abortMediaCalls = vi.fn()
vi.mock('@genoffice/ai-search', async () => ({
  ...(await import('../../../packages/ai-search/src/media-call-abort')),
  abortMediaCalls: (...args: unknown[]) => abortMediaCalls(...args),
  documentMediaRoots: () => [],
  createCodexImageGenerator: () => ({ generate: async () => null, models: async () => null }),
  registerCodexImageGenerator: () => {},
  createAntigravityImageGenerator: () => async () => null,
  registerAntigravityImageGenerator: () => {},
  registerSubscriptionStatusSettler: () => {},
}))

const streamForProvider = vi.fn()
vi.mock('@genoffice/ai-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider')>()),
  streamForProvider: (...args: unknown[]) => streamForProvider(...args),
}))
let target: Record<string, unknown>
vi.mock('../src/main/ai-run', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/main/ai-run')>()),
  resolveAiRun: () => target,
}))
vi.mock('@genoffice/ai-provider/subscription', () => ({
  ensureSubscriptionIpc: () => ({ cancelLogin: async () => ({ ok: true }) }),
  sharedSubscriptionStatuses: () => ({}),
  detectSubscriptionLogin: async (provider: string) => ({ provider, state: 'signed-out' }),
  listSubscriptionModels: async () => undefined,
  subscriptionStatusErrorText: (kind: string, detail: string) => `${kind}: ${detail}`,
}))
vi.mock('@genoffice/ai-provider/codex-app-server', () => ({
  shutdownCodexAppServers: () => {},
  listCodexModels: async () => ({ models: [] }),
}))
vi.mock('@genoffice/ai-provider/custom-models', () => ({}))
vi.mock('../src/main/lazy-media', () => ({ readLazyMedia: async () => null }))
vi.mock('../src/main/lazy-media-inline', () => ({}))

import type { AiStreamChunk, StreamCallbacks } from '@genoffice/ai-provider'
import { stopAllAiJobs } from '@genoffice/electron-utils/ai-activity'
import { activeAiStreamCount, registerAiIpc } from '../src/main/docs-main'

let nextId = 900
class FakeContents extends EventEmitter {
  id = ++nextId
  destroyed = false
  isDestroyed = () => this.destroyed
  sent: AiStreamChunk[] = []
  send = (_channel: string, chunk: AiStreamChunk) => void this.sent.push(chunk)
  close() {
    this.destroyed = true
    this.emit('destroyed')
  }
}

type ProviderCall = {
  provider: string
  system: string
  tools: unknown[]
  maxTokens: number
  callbacks: StreamCallbacks & { sessionId?: string }
  options: unknown
}

/** the provider answers with what `play` does through the callbacks */
function provider(play: (callbacks: ProviderCall['callbacks']) => unknown): () => ProviderCall {
  let call!: ProviderCall
  streamForProvider.mockImplementationOnce(async (...args: unknown[]) => {
    call = {
      provider: args[0] as string,
      system: args[2] as string,
      tools: args[4] as unknown[],
      maxTokens: args[5] as number,
      callbacks: args[6] as ProviderCall['callbacks'],
      options: args[7],
    }
    await play(call.callbacks)
  })
  return () => call
}

const untilAborted = (callbacks: ProviderCall['callbacks']) =>
  new Promise<void>((_resolve, reject) => {
    callbacks.signal!.addEventListener('abort', () => reject(new Error('aborted')))
  })

const stream = (sender: FakeContents, extra: Record<string, unknown> = {}) =>
  handlers.get('ai:stream')!(
    { sender },
    {
      requestId: 'r',
      settings: {},
      system: 'the system text',
      messages: [{ role: 'user', text: 'hello' }],
      maxTokens: 100,
      ...extra,
    },
  ) as Promise<void>

beforeAll(() => registerAiIpc())

beforeEach(() => {
  streamForProvider.mockReset()
  abortMediaCalls.mockReset()
  target = { ok: true, settings: {}, provider: 'anthropic', config: { model: 'm' } }
})

afterEach(async () => {
  await stopAllAiJobs()
})

describe('ai:stream', () => {
  it('passes the answer on in order, what was batched ahead of a tool call', async () => {
    const sender = new FakeContents()
    const call = provider((on) => {
      on.onReasoningDelta?.('think')
      on.onDelta('one ')
      on.onDelta('two')
      on.onToolCall?.({ id: 't', name: 'read', input: {} } as never)
      on.onUsage?.({ inputTokens: 1, outputTokens: 2 } as never)
      on.onInputTruncated?.()
      on.onStopReason?.('tool_use')
    })
    await stream(sender, { sessionId: 's1' })
    expect(sender.sent.map((chunk) => chunk.type)).toEqual([
      'reasoning',
      'delta',
      'tool-call',
      'usage',
      'input-truncated',
      'done',
    ])
    expect(sender.sent[1]).toEqual({ requestId: 'r', type: 'delta', text: 'one two' })
    expect(sender.sent.at(-1)).toEqual({ requestId: 'r', type: 'done', stopReason: 'tool_use' })
    expect(call()).toMatchObject({
      provider: 'anthropic',
      system: 'the system text',
      tools: [],
      maxTokens: 100,
      options: undefined,
    })
    expect(call().callbacks.sessionId).toBe('s1')
    expect(activeAiStreamCount()).toBe(0)
  })

  it('answers a request no provider can run with the cause, calling none', async () => {
    target = { ok: false, refusal: { error: 'not connected', errorCode: 'not-connected' } }
    const sender = new FakeContents()
    await stream(sender)
    expect(sender.sent).toEqual([
      { requestId: 'r', type: 'error', error: 'not connected', errorCode: 'not-connected' },
    ])
    expect(streamForProvider).not.toHaveBeenCalled()
  })

  it('tells a provider failure as an error after the text that arrived', async () => {
    const sender = new FakeContents()
    provider((on) => {
      on.onDelta('half')
      throw new Error('boom')
    })
    await stream(sender)
    expect(sender.sent).toEqual([
      { requestId: 'r', type: 'delta', text: 'half' },
      expect.objectContaining({ requestId: 'r', type: 'error', error: 'boom' }),
    ])
  })

  it('Stop ends it as an ordinary end, and the tab’s media calls unless told otherwise', async () => {
    const sender = new FakeContents()
    provider(untilAborted)
    const running = stream(sender)
    await vi.waitFor(() => expect(streamForProvider).toHaveBeenCalled())
    expect(activeAiStreamCount()).toBe(1)
    handlers.get('ai:stream-cancel')!({ sender }, 'r', 'request')
    await running
    expect(sender.sent).toEqual([{ requestId: 'r', type: 'done' }])
    expect(abortMediaCalls).not.toHaveBeenCalled()
    handlers.get('ai:stream-cancel')!({ sender }, 'r')
    expect(abortMediaCalls).toHaveBeenCalledWith(sender.id)
  })

  it('a closed tab ends it, and nothing is sent there any more', async () => {
    const sender = new FakeContents()
    provider(untilAborted)
    const running = stream(sender)
    await vi.waitFor(() => expect(streamForProvider).toHaveBeenCalled())
    sender.close()
    await running
    expect(sender.sent).toEqual([])
    expect(sender.listenerCount('destroyed')).toBe(0)
  })

  it('gives a local server its own time limit', async () => {
    target = {
      ok: true,
      provider: 'custom',
      config: { model: 'm' },
      settings: {
        customEndpoint: 'home',
        customEndpoints: [
          {
            id: 'home',
            name: 'Home',
            kind: 'local',
            baseUrl: 'http://127.0.0.1:1',
            timeoutMs: 90_000,
          },
        ],
      },
    }
    const call = provider((on) => on.onDelta('hi'))
    await stream(new FakeContents())
    expect(call().options).toEqual({ timeoutMs: 90_000 })
  })
})

describe('ai:stream on an ACP agent', () => {
  it('only a turn of the person’s conversation gets the way to run tools', async () => {
    const call = provider(() => {})
    await stream(new FakeContents())
    expect(call().callbacks.onAcpToolCall).toBeUndefined()
    expect(call().callbacks.onAcpNativeDone).toBeUndefined()
  })

  it('has the asking tab run the tool: no other tab can answer', async () => {
    const sender = new FakeContents()
    let result: unknown
    provider(async (on) => {
      on.onDelta('looking')
      result = await on.onAcpToolCall!({ id: 't', name: 'read', input: {} } as never)
      on.onAcpNativeDone?.()
    })
    const running = stream(sender, { interactive: true })
    await vi.waitFor(() => expect(sender.sent.at(-1)?.type).toBe('acp-tool-call'))
    expect(sender.sent[0]).toEqual({ requestId: 'r', type: 'delta', text: 'looking' })
    const { callId } = sender.sent.at(-1) as { callId: string }
    const answer = handlers.get('ai:acp-tool-result')!
    answer({ sender: new FakeContents() }, { requestId: 'r', callId, output: 'forged' })
    answer({ sender }, { requestId: 'r', callId, output: 'text', isError: true })
    await running
    expect(result).toEqual({ id: 't', name: 'read', output: 'text', isError: true })
    expect(sender.sent.at(-1)).toEqual({ requestId: 'r', type: 'done', acpNative: true })
  })

  it('Stop while the tool runs cancels the tool call', async () => {
    const sender = new FakeContents()
    let result: unknown
    provider(async (on) => {
      result = await on.onAcpToolCall!({ id: 't', name: 'read', input: {} } as never)
      throw new Error('aborted')
    })
    const running = stream(sender, { interactive: true })
    await vi.waitFor(() => expect(sender.sent.at(-1)?.type).toBe('acp-tool-call'))
    handlers.get('ai:stream-cancel')!({ sender }, 'r')
    await running
    expect(result).toEqual({ id: 't', name: 'read', output: 'Cancelled', isError: true })
    expect(sender.sent.at(-1)).toEqual({ requestId: 'r', type: 'done' })
  })
})
