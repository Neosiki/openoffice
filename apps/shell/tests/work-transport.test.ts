/**
 * Model turns without a window: the same watchdog and error kinds as the panels, and a stop
 * reason for every way a turn can fail.
 */
import {
  createIpcTransport,
  IPC_STREAM_SILENCE_TIMEOUT_MS,
  type AgentStreamCallbacks,
  type IpcStreamChunk,
} from '@genoffice/agent-core'
import { defaultAiSettings, type AiStreamChunk } from '@genoffice/ai-provider'
import type { WorkStop } from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkTransport, type WorkTransportOptions } from '../src/main/projects/work/transport'
import type { RunTurn } from '../src/main/projects/work/types'
import { keySettings, say, scripted, texts, type Step } from './helpers/work-fakes'

const callbacks = () => {
  const said: string[] = []
  return {
    said,
    onDelta: (text: string) => void said.push(text),
    onReasoning: vi.fn(),
    onToolCall: vi.fn(),
    onStopReason: vi.fn(),
    onUsage: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
  } satisfies AgentStreamCallbacks & { said: string[] }
}

const request = { system: 's', messages: [{ role: 'user' as const, text: 'go' }], tools: [] }

const open = (runTurn: RunTurn, extra: Partial<WorkTransportOptions> = {}) =>
  createWorkTransport({ runTurn, taskId: 't1', settings: keySettings, texts, ...extra })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})

describe('a turn', () => {
  it('goes through the gate as the task it belongs to and ends without a timer', async () => {
    const model = scripted([
      ({ emit, call }) => {
        emit({ type: 'reasoning', text: 'hm' })
        emit({ type: 'delta', text: 'hello' })
        call('read', { a: 1 })
        emit({ type: 'usage', usage: { inputTokens: 3 } })
        emit({ type: 'done', stopReason: 'max_tokens' })
      },
    ])
    const transport = open(model.runTurn)
    const cb = callbacks()
    transport.stream({ ...request, interactive: true }, cb)
    await transport.idle()
    expect(model.callers[0]!.owner).toEqual({ taskId: 't1' })
    expect(model.requests[0]).toMatchObject({ system: 's', interactive: true })
    expect(cb.said).toEqual(['hello'])
    expect(cb.onReasoning).toHaveBeenCalledWith('hm')
    expect(cb.onToolCall).toHaveBeenCalledWith(expect.objectContaining({ name: 'read' }))
    expect(cb.onUsage).toHaveBeenCalledWith({ inputTokens: 3 })
    expect(cb.onStopReason).toHaveBeenCalledWith('max_tokens')
    expect(cb.onDone).toHaveBeenCalledOnce()
    expect(transport.failure()).toBeNull()
  })

  it('says what a panel’s transport says of the same chunks', async () => {
    const chunks: Omit<AiStreamChunk, 'requestId'>[] = [
      { type: 'ping' },
      { type: 'delta', text: 'a' },
      { type: 'delta' },
      { type: 'reasoning' },
      { type: 'tool-call', toolCall: { id: '1', name: 'x', input: {} } },
      { type: 'later-kind' as never },
      { type: 'done', stopReason: 'end' },
      { type: 'delta', text: 'after the end' },
    ]
    const heard = (cb: ReturnType<typeof callbacks>) => [
      cb.said,
      cb.onReasoning.mock.calls,
      cb.onToolCall.mock.calls,
      cb.onStopReason.mock.calls,
      cb.onDone.mock.calls,
      cb.onError.mock.calls,
    ]
    const work = callbacks()
    const transport = open(scripted([({ emit }) => chunks.forEach((c) => emit(c))]).runTurn)
    transport.stream(request, work)
    await transport.idle()

    const panel = callbacks()
    let listener: (chunk: IpcStreamChunk) => void = () => undefined
    createIpcTransport({
      onStream: (l) => {
        listener = l
        return () => undefined
      },
      start: ({ requestId }) =>
        chunks.forEach((chunk) => listener({ requestId, ...chunk } as IpcStreamChunk)),
      cancel: () => undefined,
      getSettings: () => null,
      unknownErrorText: () => 'unknown',
    }).stream(request, panel)
    expect(heard(work)).toEqual(heard(panel))
  })

  it('cuts a turn off when nothing is heard for too long, and pings keep it alive', async () => {
    let cut = false
    const model = scripted([
      async (turn) => {
        await vi.advanceTimersByTimeAsync(IPC_STREAM_SILENCE_TIMEOUT_MS - 1)
        turn.emit({ type: 'ping' })
        await turn.hang()
        cut = true
      },
    ])
    const transport = open(model.runTurn)
    const cb = callbacks()
    transport.stream(request, cb)
    await vi.advanceTimersByTimeAsync(IPC_STREAM_SILENCE_TIMEOUT_MS - 1)
    expect(cb.onError).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(cb.onError).toHaveBeenCalledOnce()
    await transport.idle()
    expect(cut).toBe(true)
    expect(transport.failure()).toEqual({
      why: 'connection',
      kind: 'timeout',
      provider: 'anthropic',
    })
  })

  it('does not count the time a tool of an agent program takes', async () => {
    let answer: (output: string) => void = () => undefined
    const model = scripted([
      async (turn) => {
        const result = await turn.live('ask', {})
        turn.emit({ type: 'delta', text: result.output })
      },
    ])
    const transport = open(model.runTurn)
    const began = Date.now()
    const cb = {
      ...callbacks(),
      onLiveToolCall: ({ id, name }: { id: string; name: string }) =>
        new Promise<{ id: string; name: string; output: string }>((resolve) => {
          answer = (output) => resolve({ id, name, output })
        }),
    }
    transport.stream(request, cb)
    await vi.advanceTimersByTimeAsync(10 * IPC_STREAM_SILENCE_TIMEOUT_MS)
    expect(cb.onError).not.toHaveBeenCalled()
    expect(transport.agentTurnSince()).toBe(began)
    answer('lunch')
    await transport.idle()
    expect(cb.said).toEqual(['lunch'])
    expect(cb.onDone).toHaveBeenCalledWith({ acpNative: true })
    expect(transport.agentTurnSince()).toBeNull()
  })

  it('ends the turn on a cancel, also one that comes before the gate opened', async () => {
    const model = scripted([(turn) => turn.hang(), (turn) => turn.hang()])
    const early = open(async (req, caller) => {
      await Promise.resolve()
      return model.runTurn(req, caller)
    })
    const first = callbacks()
    early.stream(request, first).cancel()
    await early.idle()
    expect(first.onDone).toHaveBeenCalledOnce()

    const late = callbacks()
    const handle = early.stream(request, late)
    await Promise.resolve()
    handle.cancel()
    await early.idle()
    expect(late.onDone).toHaveBeenCalledOnce()
    expect(early.failure()).toBeNull()
    expect(model.active()).toBe(0)
  })

  it('does not open an agent program where none is wanted', async () => {
    const model = scripted([() => undefined])
    const transport = open(model.runTurn, { agentPrograms: false })
    transport.stream({ ...request, interactive: true }, callbacks())
    await transport.idle()
    expect(model.requests[0]).not.toHaveProperty('interactive')
  })
})

describe('why a turn failed', () => {
  const failing = async (step: Step): Promise<WorkStop | null> => {
    const transport = open(scripted([step]).runTurn)
    const cb = callbacks()
    transport.stream(request, cb)
    await transport.idle()
    expect(cb.onError).toHaveBeenCalledOnce()
    return transport.failure()
  }
  const error =
    (fields: Omit<Partial<AiStreamChunk>, 'requestId' | 'type'>): Step =>
    ({ emit }) =>
      emit({ type: 'error', ...fields })

  it.each<[Parameters<typeof error>[0], WorkStop]>([
    [
      { errorCode: 'rate-limit', errorProvider: 'claude-code', errorResetsAt: 9 },
      { why: 'limit', kind: 'rate-limit', provider: 'claude-code', resetsAt: 9 },
    ],
    [
      { errorCode: 'free-limit', errorResetsAt: 9 },
      { why: 'limit', kind: 'free-limit', provider: 'anthropic', resetsAt: 9 },
    ],
    [{ errorCode: 'credits' }, { why: 'limit', kind: 'credits', provider: 'anthropic' }],
    [
      { errorCode: 'free-ai', errorFreeCode: 'daily_limit' },
      { why: 'limit', kind: 'free-ai', provider: 'anthropic', freeCode: 'daily_limit' },
    ],
    [
      { errorCode: 'free-ai', errorFreeCode: 'partner_disabled' },
      { why: 'connection', kind: 'free-ai', provider: 'anthropic', freeCode: 'partner_disabled' },
    ],
    [
      { errorCode: 'free-ai', errorFreeCode: 'request_too_large' },
      { why: 'failed', reason: 'model', detail: 'The AI run stopped: free-ai' },
    ],
    [
      { errorCode: 'signed-out', errorProvider: 'codex' },
      { why: 'connection', kind: 'signed-out', provider: 'codex' },
    ],
    [{ errorCode: 'network' }, { why: 'connection', kind: 'network', provider: 'anthropic' }],
    [{ error: 'no', refusedBy: 'drive' }, { why: 'drive' }],
    [{ error: 'no', refusedBy: 'ai-off' }, { why: 'ai-off' }],
    [{ error: 'bad\nrequest' }, { why: 'failed', reason: 'model', detail: 'bad request' }],
  ])('%j', async (fields, stop) => {
    expect(await failing(error(fields))).toEqual(stop)
  })

  it('is this document alone when the gate breaks or ends without an answer', async () => {
    expect(
      await failing(() => {
        throw new Error('broken')
      }),
    ).toEqual({ why: 'failed', reason: 'model', detail: 'broken' })
    const transport = open(async () => undefined)
    const cb = callbacks()
    transport.stream(request, cb)
    await transport.idle()
    expect(cb.onError).toHaveBeenCalledOnce()
  })

  it('takes a request close to the window of a local model for refused, and sends nothing', async () => {
    const settings = defaultAiSettings()
    settings.provider = 'custom'
    settings.customEndpoint = 'l'
    settings.customEndpoints = [
      {
        id: 'l',
        name: 'l',
        baseUrl: 'http://127.0.0.1:1/v1',
        apiKey: '',
        model: 'm',
        kind: 'local',
        modelProfiles: { m: { contextLength: 4096, contextSource: 'server' } },
      },
    ]
    const model = scripted([])
    const transport = open(model.runTurn, { settings: () => settings })
    const cb = callbacks()
    transport.stream({ ...request, system: 'x'.repeat(40_000) }, cb)
    expect(cb.onError).toHaveBeenCalledOnce()
    expect(model.requests).toHaveLength(0)
    expect(transport.failure()).toMatchObject({ why: 'failed', reason: 'model' })

    // a window nobody reported is no reason to refuse
    delete settings.customEndpoints[0]!.modelProfiles
    const asked = scripted([say('fine')])
    const other = open(asked.runTurn, { settings: () => settings })
    other.stream({ ...request, system: 'x'.repeat(40_000) }, callbacks())
    await other.idle()
    expect(other.failure()).toBeNull()
    expect(asked.requests).toHaveLength(1)
  })
})
