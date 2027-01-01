// @vitest-environment node
/**
 * A model turn the main process runs for a task of its own, with no screen
 * behind it (`runAiTurn` with a task as owner). It passes the same gate as a
 * screen's request, which ai-stream-main.test.ts covers end to end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const streamForProvider = vi.fn()
vi.mock('@genoffice/ai-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider')>()),
  streamForProvider: (...args: unknown[]) => streamForProvider(...args),
}))
vi.mock('@genoffice/ai-provider/subscription', () => ({
  sharedSubscriptionStatuses: () => (ready ? { antigravity: ANTIGRAVITY_READY } : {}),
}))
let ready = false
const ANTIGRAVITY_READY = {
  provider: 'antigravity',
  state: 'ready',
  loginMethod: 'subscription',
  meteredAccepted: false,
}

import {
  defaultAiSettings,
  type AiStreamChunk,
  type AiStreamRequest,
  type StreamCallbacks,
} from '@genoffice/ai-provider'
import { runningAiJobCount, stopAllAiJobs } from '@genoffice/electron-utils/ai-activity'
import { setAiRunGuard, type AiRunGuardInput } from '@genoffice/electron-utils/ai-run-guard'
import { cancelAiTurn, runAiTurn, type AiTurnCaller } from '../src/main/ai-turn'

const keySettings = () => {
  const settings = defaultAiSettings()
  settings.provider = 'anthropic'
  settings.providers.anthropic = { apiKey: 'k', model: 'm' }
  return settings
}

const request = (extra: Partial<AiStreamRequest> = {}): AiStreamRequest => ({
  requestId: 'r',
  settings: keySettings(),
  system: 's',
  messages: [{ role: 'user', text: 'write it' }],
  ...extra,
})

function task(taskId = 't1') {
  const chunks: AiStreamChunk[] = []
  const unwatch = vi.fn()
  const caller: AiTurnCaller = {
    owner: { taskId },
    send: (chunk) => void chunks.push(chunk),
    texts: { noApiKey: (provider) => `no key: ${provider}`, noModel: () => 'no model' },
    watch: () => unwatch,
    runAcpTool: async (toolCall) => ({ id: toolCall.id, name: toolCall.name, output: 'ran here' }),
  }
  return { caller, chunks, unwatch }
}

const untilAborted = (...args: unknown[]) =>
  new Promise<void>((_resolve, reject) => {
    const { signal } = args[6] as StreamCallbacks
    signal!.addEventListener('abort', () => reject(new Error('aborted')))
  })

beforeEach(() => {
  streamForProvider.mockReset()
  ready = false
})
afterEach(async () => {
  setAiRunGuard('test', null)
  await stopAllAiJobs()
})

describe('runAiTurn for a task', () => {
  it('asks the shell’s checks as the task it is, and stops at a refusal', async () => {
    const asked: AiRunGuardInput[] = []
    setAiRunGuard('test', (input) => {
      asked.push(input)
      return 'not now'
    })
    const { caller, chunks } = task()
    await runAiTurn(request(), caller)
    expect(asked).toEqual([{ taskId: 't1', provider: 'anthropic', model: 'm' }])
    expect(chunks).toEqual([{ requestId: 'r', type: 'error', error: 'not now', refusedBy: 'test' }])
    expect(streamForProvider).not.toHaveBeenCalled()
    expect(runningAiJobCount()).toBe(0)
  })

  it('never moves to a provider the person did not choose', async () => {
    const settings = keySettings()
    settings.provider = 'claude-code'
    const { caller, chunks } = task()
    await runAiTurn(request({ settings }), caller)
    expect(chunks).toEqual([
      expect.objectContaining({ type: 'error', errorProvider: 'claude-code' }),
    ])
    expect(streamForProvider).not.toHaveBeenCalled()
  })

  it('counts as one running job per task, and turning AI off stops each', async () => {
    streamForProvider.mockImplementation(untilAborted)
    const a = task('a')
    const b = task('b')
    const running = [
      runAiTurn(request({ requestId: 'a1' }), a.caller),
      runAiTurn(request({ requestId: 'a2' }), a.caller),
      runAiTurn(request({ requestId: 'b1' }), b.caller),
    ]
    expect(runningAiJobCount()).toBe(2)
    expect(await stopAllAiJobs()).toBe(2)
    await Promise.all(running)
    expect(a.chunks).toEqual([
      { requestId: 'a1', type: 'done' },
      { requestId: 'a2', type: 'done' },
    ])
    expect(b.chunks).toEqual([{ requestId: 'b1', type: 'done' }])
    expect(b.unwatch).toHaveBeenCalledTimes(1)
    expect(runningAiJobCount()).toBe(0)
  })

  it('stopping one turn leaves the others running', async () => {
    streamForProvider.mockImplementation(untilAborted)
    const a = task('a')
    const b = task('b')
    const first = runAiTurn(request({ requestId: 'a1' }), a.caller)
    const second = runAiTurn(request({ requestId: 'b1' }), b.caller)
    cancelAiTurn('a1')
    await first
    expect(a.chunks).toEqual([{ requestId: 'a1', type: 'done' }])
    expect(b.chunks).toEqual([])
    cancelAiTurn('b1')
    await second
  })

  it('runs an ACP agent’s tool where the task runs, after the text so far', async () => {
    let result: unknown
    streamForProvider.mockImplementation(async (...args: unknown[]) => {
      const on = args[6] as StreamCallbacks
      on.onDelta('first')
      result = await on.onAcpToolCall!({ id: 'c', name: 'read', input: {} } as never)
    })
    const { caller, chunks } = task()
    const runAcpTool = vi.spyOn(caller, 'runAcpTool').mockImplementation(async (toolCall) => {
      expect(chunks).toEqual([{ requestId: 'r', type: 'delta', text: 'first' }])
      return { id: toolCall.id, name: toolCall.name, output: 'ran here' }
    })
    await runAiTurn(request({ interactive: true }), caller)
    expect(runAcpTool).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ id: 'c', name: 'read', output: 'ran here' })
    // a turn no person started gets no such way (decision 0192)
    await runAiTurn(request(), caller)
    expect(
      (streamForProvider.mock.calls.at(-1)![6] as StreamCallbacks).onAcpToolCall,
    ).toBeUndefined()
  })

  it('asks the checks again after each tool of an ACP agent, which reads the result in the same turn', async () => {
    let holdsDrive = false
    setAiRunGuard('test', () => (holdsDrive ? 'holds Drive content' : null))
    const results: { output: string; isError?: boolean | undefined }[] = []
    let aborted: boolean | undefined
    streamForProvider.mockImplementation(async (...args: unknown[]) => {
      const on = args[6] as StreamCallbacks
      for (const id of ['1', '2'])
        results.push(await on.onAcpToolCall!({ id, name: 'read', input: {} } as never))
      aborted = on.signal!.aborted
      on.onAcpNativeDone?.()
    })
    const { caller, chunks } = task()
    vi.spyOn(caller, 'runAcpTool').mockImplementation(async ({ id, name }) => {
      if (id === '2') holdsDrive = true
      return { id, name, output: `text ${id}` }
    })
    await runAiTurn(request({ interactive: true }), caller)
    expect(results.map(({ output }) => output)).toEqual(['text 1', 'holds Drive content'])
    expect(results[1]!.isError).toBe(true)
    expect(aborted).toBe(true)
    expect(chunks).toEqual([
      { requestId: 'r', type: 'error', error: 'holds Drive content', refusedBy: 'test' },
    ])
  })

  it('keeps no agent program waiting after the turn of a task', async () => {
    streamForProvider.mockResolvedValue(undefined)
    const sessionOf = async (provider: 'antigravity' | 'anthropic') => {
      const settings = keySettings()
      settings.provider = provider
      ready = provider === 'antigravity'
      await runAiTurn(request({ settings, sessionId: 's' }), task().caller)
      return (streamForProvider.mock.calls.at(-1)![6] as StreamCallbacks).sessionId
    }
    expect(await sessionOf('anthropic')).toBe('s')
    expect(await sessionOf('antigravity')).toBeUndefined()
  })
})

describe('whose answer a turn is', () => {
  const upstage = (model: string) => {
    const settings = defaultAiSettings()
    settings.provider = 'upstage'
    settings.providers.upstage = { apiKey: 'k', model }
    return settings
  }

  it.each([
    ['a Solar model', upstage('solar-pro4'), { solar: true }],
    ['another AI', keySettings(), {}],
  ])('the last chunk of %s says so', async (_name, settings, mark) => {
    streamForProvider.mockImplementation(async () => undefined)
    const { caller, chunks } = task()
    await runAiTurn(request({ settings }), caller)
    expect(chunks.at(-1)).toEqual({ requestId: 'r', type: 'done', ...mark })
  })

  it.each([
    [request({ solarOnly: true }), { solarOnly: true }],
    [request(), undefined],
  ])('tells the provider what the conversation knows of its answers', async (asked, options) => {
    streamForProvider.mockClear()
    streamForProvider.mockImplementation(async () => undefined)
    await runAiTurn(asked, task().caller)
    expect(streamForProvider.mock.calls[0]?.[7]).toEqual(options)
  })
})
