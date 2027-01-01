import { describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  answerMark,
  createIpcTransport,
  keptAnswer,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentToolCall,
  type AgentTransport,
  type IpcStreamChunk,
  type IpcStreamStart,
  type ToolExecution,
} from '../src'

type Ai = 'solar' | 'other'
interface Turn {
  by: Ai
  text?: string
  calls?: AgentToolCall[]
  error?: string
}

/** answers turn after turn; `requests` is what each one was sent with */
function scripted(turns: Turn[]) {
  const requests: AgentStreamRequest[] = []
  const transport: AgentTransport = {
    stream(request: AgentStreamRequest, cb: AgentStreamCallbacks) {
      requests.push(request)
      const turn = turns.shift() ?? { by: 'other', text: 'no more turns' }
      queueMicrotask(() => {
        if (turn.text) cb.onDelta(turn.text)
        for (const call of turn.calls ?? []) cb.onToolCall(call)
        if (turn.error) cb.onError(turn.error)
        else cb.onDone(turn.by === 'solar' ? { solar: true } : undefined)
      })
      return { cancel: () => cb.onDone() }
    },
  }
  return { requests, transport, told: () => requests.map((r) => r.solarOnly === true) }
}

const call = (name: string): AgentToolCall => ({ id: `id-${name}`, name, input: {} })

function conversation(
  turns: Turn[],
  options: {
    tracksAnswers?: boolean
    execute?: (c: AgentToolCall) => ToolExecution
    compaction?: { maxBytes: number; keepRecentBytes: number; disableLlmSummary?: boolean }
  } = {},
) {
  const script = scripted(turns)
  let settle: () => void = () => undefined
  const loop = new AgentLoop({
    transport: script.transport,
    tracksAnswers: options.tracksAnswers ?? true,
    ...(options.compaction ? { compaction: options.compaction } : {}),
    skill: {
      id: 'test',
      systemPrompt: 'test',
      tools: ['read_blocks', 'analyze_media', 'mcp__notes__find'].map((name) => ({
        name,
        description: name,
        inputSchema: { type: 'object', properties: {} },
      })),
      executeTool: options.execute ?? ((c) => ({ output: 'result', summary: c.name })),
    },
    events: { onDone: () => settle(), onError: () => settle() },
  })
  const say = (text: string) =>
    new Promise<void>((resolve) => {
      settle = resolve
      loop.run(text)
    })
  return { ...script, loop, say }
}

describe('a conversation knows whether every AI answer in it is Solar', () => {
  it('Solar alone: every request says so', async () => {
    const c = conversation([
      { by: 'solar', text: 'one' },
      { by: 'solar', text: 'two' },
    ])
    await c.say('a')
    await c.say('b')
    expect(c.told()).toEqual([true, true])
    expect(c.loop.solarOnly).toBe(true)
  })

  it('another AI answered before: no later request says so, however often Solar answers', async () => {
    const c = conversation([
      { by: 'solar', text: 'one' },
      { by: 'other', text: 'two' },
      { by: 'solar', text: 'three' },
      { by: 'solar', text: 'four' },
    ])
    for (const text of ['a', 'b', 'c', 'd']) await c.say(text)
    expect(c.told()).toEqual([true, true, false, false])
  })

  it('a new conversation starts over', async () => {
    const c = conversation([
      { by: 'other', text: 'one' },
      { by: 'solar', text: 'two' },
      { by: 'solar', text: 'three' },
    ])
    await c.say('a')
    await c.say('b')
    c.loop.reset()
    await c.say('c')
    expect(c.told()).toEqual([true, false, true])
  })

  it.each([false, true])(
    'a summary of another AI’s answers changes nothing (folded without a model: %s)',
    async (disableLlmSummary) => {
      const long = 'x'.repeat(3000)
      const c = conversation(
        [
          { by: 'other', text: long },
          { by: 'solar', text: 'summary or answer' },
          { by: 'solar', text: 'answer' },
          { by: 'solar', text: 'answer' },
          { by: 'solar', text: 'answer' },
        ],
        { compaction: { maxBytes: 2000, keepRecentBytes: 100, disableLlmSummary } },
      )
      await c.say(long)
      await c.say('b')
      await c.say('c')
      expect(c.loop.messages.some((m) => m.role === 'assistant' && m.text === long)).toBe(false)
      expect(c.told().slice(1).some(Boolean)).toBe(false)
    },
  )

  it('a summary another AI wrote of a Solar conversation ends it', async () => {
    const long = 'x'.repeat(3000)
    const c = conversation(
      [
        { by: 'solar', text: 'short' },
        { by: 'solar', text: long },
        { by: 'other', text: 'summary' },
        { by: 'solar', text: 'answer' },
      ],
      { compaction: { maxBytes: 2000, keepRecentBytes: 100 } },
    )
    for (const text of ['a', 'b', 'c']) await c.say(text)
    expect(c.told()).toEqual([true, true, true, false])
  })

  it.each([
    ['read_blocks', true],
    ['analyze_media', false],
    ['mcp__notes__find', false],
  ])('after a call of %s: %s', async (name, solarOnly) => {
    const c = conversation([
      { by: 'solar', calls: [call(name)] },
      { by: 'solar', text: 'done' },
    ])
    await c.say('a')
    expect(c.told()).toEqual([true, solarOnly])
  })

  it('a tool may say that its result is another AI’s', async () => {
    const c = conversation(
      [
        { by: 'solar', calls: [call('read_blocks')] },
        { by: 'solar', text: 'done' },
      ],
      { execute: () => ({ output: 'read by an AI', summary: 'read', otherAi: true }) },
    )
    await c.say('a')
    expect(c.told()).toEqual([true, false])
  })

  it('a loop that works on text handed to it never says so', async () => {
    const c = conversation([{ by: 'solar', text: 'one' }], { tracksAnswers: false })
    await c.say('a')
    expect(c.told()).toEqual([false])
  })
})

describe('a kept conversation', () => {
  const user = { role: 'user' as const, text: 'q' }
  const solar = { role: 'assistant' as const, text: 'a', ai: 'solar' as const }
  const unknown = { role: 'assistant' as const, text: 'a' }

  it.each([
    ['all marked', [user, solar, user, solar], true],
    ['one without a mark (an older app, another AI)', [user, unknown, user, solar], false],
  ])('opened again, %s', async (_name, kept, solarOnly) => {
    const c = conversation([{ by: 'solar', text: 'one' }])
    c.loop.restore(kept.map(keptAnswer))
    await c.say('b')
    expect(c.told()).toEqual([solarOnly])
    // the mark is the app's own: no request carries it
    expect(JSON.stringify(c.requests[0]!.messages)).not.toContain('"ai"')
  })

  it('messages of another window count the same', async () => {
    const c = conversation([
      { by: 'solar', text: 'one' },
      { by: 'solar', text: 'two' },
      { by: 'solar', text: 'three' },
    ])
    await c.say('a')
    c.loop.appendHistory([user, solar])
    await c.say('b')
    c.loop.appendHistory([user, unknown])
    await c.say('c')
    expect(c.told()).toEqual([true, true, false])
    expect(JSON.stringify(c.requests)).not.toContain('"ai"')
  })

  it('an answer is marked only when the conversation is Solar’s alone', async () => {
    const c = conversation([
      { by: 'solar', text: 'one' },
      { by: 'other', text: 'two' },
      { by: 'solar', text: 'three' },
    ])
    const marks: unknown[] = []
    for (const text of ['a', 'b', 'c']) {
      await c.say(text)
      marks.push(answerMark(c.loop))
    }
    expect(marks).toEqual([{ ai: 'solar' }, {}, {}])
    expect(answerMark(null)).toEqual({})
  })
})

describe('over the bridge to the main process', () => {
  it('carries the word both ways, and its absence', () => {
    let listener: (chunk: IpcStreamChunk) => void = () => undefined
    const starts: Array<IpcStreamStart<object>> = []
    const transport = createIpcTransport<object>({
      onStream: (l) => {
        listener = l
        return () => undefined
      },
      start: (request) => void starts.push(request),
      cancel: () => undefined,
      getSettings: () => ({}),
      unknownErrorText: () => 'error',
    })
    const run = (solarOnly: boolean, chunk: Partial<IpcStreamChunk>) => {
      const onDone = vi.fn()
      transport.stream(
        { system: '', messages: [], tools: [], ...(solarOnly ? { solarOnly: true } : {}) },
        { onDelta: vi.fn(), onToolCall: vi.fn(), onDone, onError: vi.fn() },
      )
      listener({ requestId: starts.at(-1)!.requestId, type: 'done', ...chunk })
      return onDone.mock.calls[0]?.[0]
    }
    expect(run(true, { solar: true })).toEqual({ solar: true })
    expect(starts.at(-1)!.solarOnly).toBe(true)
    expect(run(false, {})).toBeUndefined()
    expect(starts.at(-1)).not.toHaveProperty('solarOnly')
  })
})
