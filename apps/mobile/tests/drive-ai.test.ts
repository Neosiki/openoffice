import { describe, expect, it, vi } from 'vitest'
import type { AgentSkill } from '@genoffice/agent-core'
import type {
  MobileAiSettingsSnapshot,
  MobileClient,
  MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { chatFromText, chatHoldsDrive, chatToText } from '../src/renderer/ai/chatStore'
import {
  createDriveConversation,
  driveDocumentRefusal,
  drivePictureRefusal,
  driveRefusal,
} from '../src/renderer/ai/driveAi'

const SETTINGS: MobileAiSettingsSnapshot = {
  selectedProvider: 'openai',
  modelByProvider: {},
  configuredProviders: {},
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}

const STATE = {
  connected: true,
  expired: false,
  name: '',
  email: '',
  trainingAck: true,
  aiAccess: true,
  waiting: 0,
  copiesBytes: 0,
  questions: [],
}

function clientOf(answers: Record<string, unknown>) {
  const invoke = vi.fn(async (command: string) => {
    const answer = answers[command.replace('mobile_drive_', '')]
    if (answer instanceof Error) throw answer
    return answer
  })
  const transport = { invoke, listen: async () => () => {} } as unknown as MobileTransport
  return { client: { transport } as MobileClient, invoke }
}

const at = (provider: string, model = 'm') => ({ provider, model })

describe('which AI gets Drive files', () => {
  it('refuses connections that may train', () => {
    const openRouter = (freeOnly: boolean): MobileAiSettingsSnapshot => ({
      ...SETTINGS,
      configuredProviders: { openrouter: { hasKey: true, models: [], freeOnly } },
    })
    expect(driveRefusal(at('gemini'), SETTINGS)).toBe('drive-free-ai')
    expect(driveRefusal(at('openrouter', 'a/b:free'), openRouter(false))).toBe('drive-free-ai')
    expect(driveRefusal(at('openrouter', 'a/b'), openRouter(true))).toBe('drive-free-ai')
    expect(driveRefusal(at('openrouter', 'a/b'), openRouter(false))).toBeNull()
    expect(driveRefusal(at('anthropic'), SETTINGS)).toBeNull()
    expect(driveRefusal(at('upstage-free'), SETTINGS)).toBeNull()
  })

  it('looks where the document is from only for those, and refuses when it cannot tell', async () => {
    const from = async (answer: unknown, provider: string, state: unknown = STATE) => {
      const { client, invoke } = clientOf({ state, is_document: answer })
      const refusal = await driveDocumentRefusal(client, 's1', at(provider), SETTINGS)
      return [refusal, invoke.mock.calls.length]
    }
    expect(await from(true, 'gemini')).toEqual(['drive-free-ai', 2])
    expect(await from(false, 'gemini')).toEqual([null, 2])
    expect(await from(new Error('gone'), 'gemini')).toEqual(['drive-free-ai', 2])
    expect(await from(true, 'gemini', new Error('gone'))).toEqual(['drive-free-ai', 1])
    // disconnected, a copy from before may still be open
    expect(await from(true, 'gemini', { ...STATE, connected: false })).toEqual(['drive-free-ai', 2])
    // a build without Drive
    expect(await from(true, 'gemini', null)).toEqual([null, 1])
    expect(await from(true, 'openai')).toEqual([null, 0])
  })
})

describe('a picture made from the open document', () => {
  it('goes by the provider that makes it', async () => {
    const ask = async (provider: string, fromDrive: unknown) => {
      const { client } = clientOf({ state: STATE, is_document: fromDrive })
      return drivePictureRefusal(client, 's1', at(provider), SETTINGS)
    }
    expect(await ask('gemini', true)).toMatch(/^Drive files are not given to the AI in use/)
    expect(await ask('gemini', new Error('no such document'))).toMatch(/^Drive files/)
    expect(await ask('gemini', false)).toBeNull()
    expect(await ask('openai', true)).toBeNull()
  })
})

describe('the AI reading Drive', () => {
  const run = (skill: AgentSkill, name: string, input: Record<string, unknown>) =>
    Promise.resolve(skill.executeTool({ id: '1', name, input }))

  it('has no tools without a connection, the confirmation or the switch', async () => {
    for (const off of [
      null,
      { ...STATE, connected: false },
      { ...STATE, trainingAck: false },
      { ...STATE, aiAccess: false },
    ]) {
      const drive = createDriveConversation(clientOf({ state: off }).client)
      await drive.prepare(null)
      expect(drive.skill.tools).toEqual([])
      expect(drive.skill.systemPrompt).toBe('')
    }
  })

  it('pages through one download and then keeps text on the phone', async () => {
    const { client, invoke } = clientOf({
      state: STATE,
      ai_read: { name: 'a.md', version: '1', text: 'x'.repeat(30_000) },
    })
    const drive = createDriveConversation(client)
    await drive.prepare(null)
    const inner: AgentSkill = {
      id: 'doc',
      systemPrompt: '',
      tools: [],
      executeTool: vi.fn(() => ({ output: 'went out', summary: '' })),
    }
    const guarded = drive.guard(inner)
    expect((await run(guarded, 'web_search', { query: 'q' })).output).toBe('went out')

    const first = await run(drive.skill, 'drive_read', { file_id: 'f1' })
    expect(first.output).toContain('characters 0..24000 of 30000')
    const second = await run(drive.skill, 'drive_read', { file_id: 'f1', offset: 24000 })
    expect(second.output).toContain('characters 24000..30000 of 30000 (end)')
    expect(invoke.mock.calls.filter(([c]) => c === 'mobile_drive_ai_read')).toHaveLength(1)

    expect((await run(guarded, 'web_search', { query: 'q' })).isError).toBe(true)
    // the next run of the conversation as well, though its loop starts without tool results
    await drive.prepare(null)
    guarded.buildContext?.()
    expect((await run(drive.guard(inner), 'read_url', { url: 'https://a.b' })).isError).toBe(true)
    expect((await run(drive.guard(inner), 'replace_text', {})).output).toBe('went out')
    expect(drive.holdsDrive()).toBe(true)
  })

  it('reads a PDF through the page and says when it holds no text', async () => {
    const { client } = clientOf({
      state: STATE,
      ai_read: { name: 'a.pdf', version: '1', pdf: 'token' },
      ai_pdf: new ArrayBuffer(4),
    })
    const read = async (text: string) => {
      const drive = createDriveConversation(client, async () => text)
      await drive.prepare(null)
      return run(drive.skill, 'drive_read', { file_id: 'f1' })
    }
    expect((await read('[page 1]\n글')).output).toContain('글')
    expect((await read(' ')).output).toContain('no text')
  })

  it('answers a refused AI with the reason, and asks Drive nothing', async () => {
    const { client, invoke } = clientOf({ state: STATE })
    const drive = createDriveConversation(client)
    await drive.prepare('drive-free-ai')
    for (const [name, input] of [
      ['drive_search', { query: 'a' }],
      ['drive_read', { file_id: 'f1' }],
    ] as const) {
      const answer = await run(drive.skill, name, input)
      expect(answer.isError).toBe(true)
      expect(answer.output).toContain('free connection')
    }
    expect(invoke.mock.calls.map(([c]) => c)).toEqual(['mobile_drive_state'])
    expect(drive.holdsDrive()).toBe(false)
  })

  it('is remembered with the kept conversation', () => {
    const messages = [{ role: 'user', text: 'a' } as const]
    const kept = chatToText(messages, () => undefined, true)
    expect(chatHoldsDrive(kept)).toBe(true)
    expect(chatFromText(kept)).toHaveLength(1)
    expect(chatHoldsDrive(chatToText(messages, () => undefined))).toBe(false)
    expect(chatHoldsDrive(null)).toBe(false)
  })
})
