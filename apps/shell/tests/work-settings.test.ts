/** How a project hands over work: what is stored, which AI is meant, and whether it may be used */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AiSettings, AiSubscriptionStatuses } from '@genoffice/ai-provider'
import { DEFAULT_WORK_SETTINGS } from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { projectsSettingsReader, updateProjectsSettings } from '../src/main/app-settings'
import {
  aiGate,
  alwaysAsks,
  chosenNow,
  connectionOf,
  lostTo,
  type AiNow,
} from '../src/main/projects/work/ai'
import { settingsPatch, WorkSettingsStore } from '../src/main/projects/work/settings'
import { exactAi, settingsWith } from '../src/shared/project-ai-pick'
import { settingsFor } from './helpers/work-app'

let dir: string
let path: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'work-settings-'))
  path = join(dir, 'app-settings.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const now = (settings: AiSettings, statuses: AiSubscriptionStatuses = {}, isOn = true): AiNow => ({
  settings,
  statuses,
  isOn,
})
const ready = (...ids: string[]) =>
  Object.fromEntries(ids.map((provider) => [provider, { provider, state: 'ready' }])) as never

const LOCAL = { id: 'here', name: '', baseUrl: 'http://localhost:1/v1', apiKey: '', kind: 'local' }
const FAR = { id: 'far', name: '', baseUrl: 'https://api.example/v1', apiKey: 'k', model: 'big' }
const withServers = (active: string, local: object = {}): AiSettings => {
  const settings = settingsFor('anthropic', {
    customEndpoints: [{ ...LOCAL, model: 'small', ...local }, FAR] as never,
  })
  return settingsWith(settings, exactAi(settings, 'custom', active))
}

describe('what is stored', () => {
  it('starts as the person has not chosen, and outlives other changes of the projects', () => {
    const store = new WorkSettingsStore(path, projectsSettingsReader(path))
    expect(store.of('p1')).toEqual(DEFAULT_WORK_SETTINGS)
    const talkAi = { provider: 'openai', model: 'm' }
    store.change('p1', { ask: false, mode: 'together', cap: 3, talkAi })
    updateProjectsSettings(path, (settings) => {
      settings.syncNoticeShown = ['p2']
    })
    const again = new WorkSettingsStore(path, projectsSettingsReader(path))
    expect(again.of('p1')).toEqual({
      ...DEFAULT_WORK_SETTINGS,
      ...{ ask: false, mode: 'together', cap: 3, talkAi },
    })
    expect(again.of('p2')).toEqual(DEFAULT_WORK_SETTINGS)
  })

  it('a pick that cannot be read does not become the choice of the app', () => {
    const work = { p1: { writeAi: { provider: 7 }, mode: 'all', cap: 9, ask: 'no' } }
    writeFileSync(path, JSON.stringify({ projects: { work } }))
    const settings = new WorkSettingsStore(path, projectsSettingsReader(path)).of('p1')
    expect(settings).toEqual({ ...DEFAULT_WORK_SETTINGS, writeAi: { provider: '' } })
    expect(aiGate(now(settingsFor('anthropic')), settings.writeAi)).toEqual({
      status: 'not-connected',
    })
  })

  it.each([
    [{ ask: 'yes' }],
    [{ mode: 'all' }],
    [{ cap: 4 }],
    [{ talkAi: { provider: 'nobody' } }],
    [{ talkAi: { provider: 'openai', model: 3 } }],
    [{ writeAi: 'openai' }],
    [{ folder: 'C:/' }],
    [[]],
    [null],
  ])('a screen cannot store %j', (raw) => {
    expect(settingsPatch(raw)).toBeNull()
  })

  it('takes over what a screen may store, and nothing beside it', () => {
    const ai = { provider: 'custom', model: 'small', endpointId: 'here', server: '9f' }
    expect(settingsPatch({ notify: false, writeAi: { ...ai, apiKey: 'x' }, talkAi: null })).toEqual(
      {
        notify: false,
        writeAi: ai,
        talkAi: null,
      },
    )
  })
})

describe('which AI is meant', () => {
  it('a pick has its own model, whatever is chosen elsewhere', () => {
    const settings = settingsFor('openai')
    settings.providers.anthropic = { apiKey: 'k', model: 'chosen elsewhere' }
    const own = settingsWith(settings, { provider: 'anthropic', model: 'mine' })
    expect(own.provider).toBe('anthropic')
    expect(own.providers.anthropic).toMatchObject({ apiKey: 'k', model: 'mine' })
    // picked without a model: the default of the program, not what was chosen since
    expect(settingsWith(settings, { provider: 'anthropic' }).providers.anthropic.model).toBe('')
  })

  it('a pick has its own server; one that is gone is replaced by none', () => {
    const settings = withServers('far')
    const own = settingsWith(settings, exactAi(settings, 'custom', 'here'))
    expect(own.providers.custom).toMatchObject({ baseUrl: LOCAL.baseUrl, model: 'small' })
    const gone = { provider: 'custom', endpointId: 'gone', model: 'small' }
    expect(chosenNow(now(settingsWith(settings, gone)))).toBeNull()
    expect(connectionOf(now(settings), gone)).toBeNull()
    expect(connectionOf(now(settings), { provider: 'removed-one' })).toBeNull()
  })

  it.each([
    ['another address', { baseUrl: 'https://paid.example/v1' }],
    ['another port', { baseUrl: 'http://localhost:2/v1' }],
    ['another question behind it', { baseUrl: 'http://localhost:1/v1?account=2' }],
    ['no longer on this PC', { kind: undefined }],
  ])('a server with %s is not the one that was picked', (_what, change) => {
    const picked = chosenNow(now(withServers('here')))!
    const changed = now(withServers('here', change))
    expect(chosenNow({ ...changed, settings: settingsWith(changed.settings, picked) })).toBeNull()
    expect(connectionOf(changed, picked)).toBeNull()
    expect(aiGate(changed, picked)).toEqual({ status: 'not-connected' })
    // the same place in another spelling is
    const same = now(withServers('here', { baseUrl: ' HTTP://LOCALHOST:1/v1/ ', name: 'New name' }))
    expect(aiGate(same, picked)).toEqual({ status: 'ok', ai: picked })
  })

  it('a key does not follow to another address of its company', () => {
    const at = (baseUrl?: string) => {
      const settings = settingsFor('openai')
      settings.providers.openai = { apiKey: 'k', model: 'm', ...(baseUrl && { baseUrl }) }
      return now(settings)
    }
    const [own, mirror] = [at(), at('https://mirror.example/v1')]
    for (const [before, after] of [
      [own, mirror],
      [mirror, own],
      [mirror, at('https://elsewhere.example/v1')],
    ] as const) {
      const picked = chosenNow(before)!
      expect(aiGate(before, picked)).toEqual({ status: 'ok', ai: picked })
      expect(aiGate(after, picked)).toEqual({ status: 'not-connected' })
      expect(connectionOf(after, picked)).toBeNull()
    }
  })

  it('a server that was picked before its address was kept is not used, and nothing fails', () => {
    const old = { provider: 'custom', endpointId: 'here', model: 'small' }
    expect(aiGate(now(withServers('here')), old)).toEqual({ status: 'not-connected' })
  })

  it('what is kept of an address does not tell it', () => {
    const picked = chosenNow(
      now(withServers('here', { baseUrl: 'https://gate.example/v1?key=sk-secret' })),
    )
    expect(picked?.server).toMatch(/^[0-9a-f]+$/)
  })

  it('the choice of the app becomes the one it stands for at that moment', () => {
    const auto = { ...settingsFor('anthropic'), provider: 'auto' as const }
    expect(chosenNow(now(auto, ready('claude-code')))).toMatchObject({ provider: 'claude-code' })
    expect(chosenNow(now(settingsFor('openai')))).toEqual({ provider: 'openai', model: 'model-1' })
    expect(chosenNow(now(withServers('here')))).toEqual({
      ...{ provider: 'custom', model: 'small', endpointId: 'here' },
      server: expect.any(String),
    })
    // a key that is filled in is never what "auto" means
    expect(chosenNow(now(auto, {}))).toBeNull()
  })
})

describe('the gate', () => {
  const status = (...args: Parameters<typeof aiGate>) => aiGate(...args).status

  it('is the one of the AI panels, then asks for tools', () => {
    const claude = settingsFor('claude-code')
    expect(status(now(claude, ready('claude-code')), null)).toBe('ok')
    expect(status(now(claude, {}), null)).toBe('checking')
    const out = { 'claude-code': { provider: 'claude-code', state: 'signed-out' } } as never
    expect(status(now(claude, out), null)).toBe('not-connected')
    expect(status(now(claude, ready('claude-code'), false), null)).toBe('ai-off')
    const unread = { ...claude, subscriptionNoticeSeen: false, subscriptionNoticeVersion: 0 }
    expect(status(now(unread, ready('claude-code')), null)).toBe('notice-due')
    const local = (tools: boolean) =>
      withServers('here', { modelProfiles: { small: { tools, toolsSource: 'server' } } })
    expect(status(now(local(false)), null)).toBe('no-tools')
    expect(status(now(local(true)), null)).toBe('ok')
  })
})

describe('the connection', () => {
  const of = (provider: string, model = 'm') => {
    const settings = settingsFor(provider)
    settings.providers.openrouter = { apiKey: 'k', model }
    return connectionOf(now(settings, ready(provider)), null)
  }

  it('takes one document at a time when it is free, local or an agent program', () => {
    expect(of('gemini')).toMatchObject({ single: true, estimateMB: 50 })
    expect(of('copilot')).toMatchObject({ single: true, estimateMB: 200 })
    expect(of('antigravity')).toMatchObject({ single: true })
    expect(of('claude-code')).toEqual({ key: 'claude-code', single: false, estimateMB: 200 })
    expect(of('chatgpt')).toMatchObject({ single: false, estimateMB: 50 })
    expect(of('openai')).toMatchObject({ single: false, estimateMB: 50 })
    const solar = { ...settingsFor('upstage-free'), freePartnerOn: true as const }
    expect(connectionOf(now(solar), null)).toMatchObject({ single: true })
    expect(connectionOf(now(withServers('here')), null)).toMatchObject({
      ...{ key: 'custom:here', single: true },
    })
    expect(connectionOf(now(withServers('far')), null)).toMatchObject({ single: false })
  })

  it('has a limit of its own for the free models of a key', () => {
    expect(of('openrouter', 'x:free')).toMatchObject({ key: 'openrouter:free', single: true })
    expect(of('openrouter', 'x')).toMatchObject({ key: 'openrouter', single: false })
  })

  it('that is only being checked is not lost; one that is signed out or off is', () => {
    const claude = settingsFor('claude-code')
    expect(connectionOf(now(claude, {}), null)).toMatchObject({ key: 'claude-code' })
    const out = { 'claude-code': { provider: 'claude-code', state: 'signed-out' } } as never
    expect(connectionOf(now(claude, out), null)).toBeNull()
    const off = { ...claude, subscriptionOff: { 'claude-code': true as const } }
    expect(connectionOf(now(off, ready('claude-code')), null)).toBeNull()
  })

  it('ends what runs only with a program that is gone, not with one nobody can ask now', () => {
    const at = (state: string, more: object = {}) =>
      lostTo(
        now({ ...settingsFor('codex'), ...more }, { codex: { provider: 'codex', state } } as never),
        { provider: 'codex' },
      )
    expect(['ready', 'checking', 'error'].map((state) => at(state))).toEqual([null, null, null])
    expect(at('signed-out')).toBe('signed-out')
    expect(at('not-installed')).toBe('not-installed')
    expect(at('ready', { subscriptionOff: { codex: true } })).toBe('off-in-app')
    expect(lostTo(now(settingsFor('codex')), { provider: 'openai', model: 'm' })).toBeNull()
  })

  it('always asks with the agent programs only', () => {
    const asks = ['antigravity', 'copilot', 'claude-code', 'codex', 'openai', 'upstage-free']
    expect(asks.filter((provider) => alwaysAsks({ provider }))).toEqual(['antigravity', 'copilot'])
    expect(alwaysAsks(null)).toBe(false)
  })
})
