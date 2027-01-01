/** A text cut inside an emoji does not make the request unreadable for the service. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentMessage } from '@genoffice/agent-core'
import { streamAnthropic } from '../src/protocols/anthropic'
import { streamGemini } from '../src/protocols/gemini'
import { requestJson } from '../src/protocols/shared'
import { okResponse, sseStream } from './test-utils'

const cb = () => ({
  signal: new AbortController().signal,
  onDelta: vi.fn(),
  onToolCall: vi.fn(),
})
const CUT = `Party 🎉🎉`.slice(0, -1)

describe('half a character in a request', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('goes out as the replacement sign, whole ones as they are', () => {
    expect(requestJson({ a: [CUT], b: '𠀀 🎉', c: 1 })).toBe(
      '{"a":["Party 🎉\ufffd"],"b":"𠀀 🎉","c":1}',
    )
    const written = { text: 'the escape \\ud83d in a source file' }
    expect(JSON.parse(requestJson(written))).toEqual(written)
  })

  it('is not in what the services get', async () => {
    const messages: AgentMessage[] = [{ role: 'user', text: CUT }]
    for (const stream of [streamAnthropic, streamGemini]) {
      const fetchMock = vi.fn().mockImplementation(async () => okResponse(sseStream([])))
      vi.stubGlobal('fetch', fetchMock)
      await stream({ apiKey: 'k', model: 'm' }, 'sys', messages, [], 100, cb()).catch(() => null)
      const body = fetchMock.mock.calls[0]![1].body as string
      expect(body).toContain('Party 🎉\ufffd"')
      expect(body).not.toMatch(/\\ud[89a-f]/)
    }
  })
})
