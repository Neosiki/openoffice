/** What a refused request means for the other documents, from the answer of the server on */
import {
  defaultAiSettings,
  streamForProvider,
  type AiProviderId,
  type StreamCallbacks,
} from '@genoffice/ai-provider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiStreamErrorChunk } from '../../docs/src/main/ai-run'
import { stopOfTurn } from '../src/main/projects/work/stops'

afterEach(() => vi.unstubAllGlobals())

const GEMINI_KEY = {
  code: 400,
  message: 'API key not valid. Please pass a valid API key.',
  status: 'INVALID_ARGUMENT',
  details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
}

/** The turn as the app sends it, up to the server */
async function stopAfter(provider: AiProviderId, status: number, error: object) {
  vi.stubGlobal('fetch', async () => Response.json({ error }, { status }))
  const settings = defaultAiSettings()
  const config = { apiKey: 'k', model: settings.providers[provider].model || 'm' }
  const cb: StreamCallbacks = {
    signal: new AbortController().signal,
    onDelta: () => undefined,
    onToolCall: () => undefined,
  }
  const failure = await streamForProvider(
    provider,
    config,
    'system',
    [{ role: 'user', text: 'go' }],
    [],
    1000,
    cb,
  ).then(
    () => null,
    (thrown: unknown) => aiStreamErrorChunk('r', thrown),
  )
  if (!failure) throw new Error('it did not fail')
  expect(failure.errorCode).toBeUndefined()
  return stopOfTurn({ message: failure.error ?? '', provider })
}

describe('a key that is refused', () => {
  it.each<[AiProviderId, number, object]>([
    ['anthropic', 401, { type: 'authentication_error', message: 'invalid x-api-key' }],
    ['openai', 401, { code: 'invalid_api_key', message: 'Incorrect API key provided' }],
    ['openrouter', 403, { code: 403, message: 'Key disabled' }],
    ['gemini', 403, { code: 403, status: 'PERMISSION_DENIED' }],
    ['gemini', 400, GEMINI_KEY],
  ])('stops the connection: %s, %i', async (provider, status, error) => {
    expect(await stopAfter(provider, status, error)).toEqual({
      ...{ why: 'connection', kind: 'not-connected', provider },
    })
  })

  it.each<[string, AiProviderId, number, object]>([
    ['another mistake', 'openai', 400, { message: 'unknown field; see HTTP 401: in the manual' }],
    [
      'a text the moderation of the router does not take',
      'openrouter',
      403,
      { code: 403, message: 'flagged', metadata: { reasons: ['x'], flagged_input: 'text' } },
    ],
  ])('is not %s: that stops its document only', async (_what, provider, status, error) => {
    expect(await stopAfter(provider, status, error)).toMatchObject({
      ...{ why: 'failed', reason: 'model' },
    })
  })
})
