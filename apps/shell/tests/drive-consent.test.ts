import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { FREE_PARTNER_ID, normalizeAiSettings } from '@genoffice/ai-provider'
import { FREE_PARTNER_CONSENT_VERSION } from '@genoffice/ai-provider/browser'
import {
  createDriveRunGuard,
  freeAiInUse,
  isFreeAi,
  solarFreeTrains,
} from '../src/main/drive/drive-consent'

const settings = (provider: string, models: Record<string, string> = {}) =>
  normalizeAiSettings({
    provider,
    providers: Object.fromEntries(
      Object.entries(models).map(([id, model]) => [id, { apiKey: 'k', model }]),
    ),
  })

describe('freeAiInUse', () => {
  it('counts Gemini and a free OpenRouter model', () => {
    expect(freeAiInUse(settings('gemini', { gemini: 'gemini-3.5-flash-lite' }))).toBe(true)
    expect(freeAiInUse(settings('openrouter', { openrouter: 'google/gemma-4-31b-it:free' }))).toBe(
      true,
    )
  })

  it('does not count a paid OpenRouter model, a key provider, a subscription or auto', () => {
    expect(freeAiInUse(settings('openrouter', { openrouter: 'anthropic/claude-x' }))).toBe(false)
    expect(freeAiInUse(settings('anthropic', { anthropic: 'claude-x' }))).toBe(false)
    expect(freeAiInUse(settings('claude-code'))).toBe(false)
    expect(freeAiInUse(settings('auto'))).toBe(false)
  })

  it('reads a provider and model the same way', () => {
    expect(isFreeAi('gemini', '')).toBe(true)
    expect(isFreeAi('openrouter', 'x:free')).toBe(true)
    expect(isFreeAi('openrouter', 'x')).toBe(false)
    expect(isFreeAi('claude-code', '')).toBe(false)
  })
})

describe('Drive AI send guard', () => {
  const drivePath = 'drive-cache/shared.docx'
  const localPath = 'local.docx'

  function setup() {
    const guard = createDriveRunGuard({
      documentOf: (id) => (id === 1 ? drivePath : null),
      isDrivePath: (path) => path === drivePath,
      refusal: () => 'blocked',
    })
    const contents = Object.assign(new EventEmitter(), { id: 2, isDestroyed: () => false })
    return { ...guard, contents }
  }

  it('uses the same provider rule for Drive documents and generated tabs with Drive material', () => {
    const { check, trackMaterials, contents } = setup()
    trackMaterials(contents, [localPath, drivePath])

    for (const senderId of [1, contents.id]) {
      expect(check({ senderId, provider: 'gemini', model: '' })).toBe('blocked')
      expect(check({ senderId, provider: 'openrouter', model: 'x:free' })).toBe('blocked')
      expect(check({ senderId, provider: 'openrouter', model: 'x' })).toBeNull()
      expect(check({ senderId, provider: 'claude-code', model: '' })).toBeNull()
    }
    expect(check({ senderId: 3, provider: 'gemini', model: '' })).toBeNull()
    // what a task has read is not known here, so it counts as holding Drive content
    expect(check({ taskId: 't', provider: 'gemini', model: '' })).toBe('blocked')
    expect(check({ taskId: 't', provider: 'claude-code', model: '' })).toBeNull()
  })

  it('allows local-only materials and forgets Drive material when its tab is destroyed', () => {
    const { check, trackMaterials, contents } = setup()
    const request = { senderId: contents.id, provider: 'gemini', model: '' }
    trackMaterials(contents, [localPath])
    expect(check(request)).toBeNull()
    trackMaterials(contents, [drivePath])
    expect(check(request)).toBe('blocked')
    contents.emit('destroyed')
    expect(check(request)).toBeNull()
  })

  it('counts a Drive file that goes along, and marks the window that hears of it', () => {
    const marked: number[] = []
    const { check } = createDriveRunGuard({
      documentOf: () => null,
      isDrivePath: (path) => path === drivePath,
      refusal: () => 'blocked',
      markWindow: (window) => marked.push(window),
    })
    const files = [localPath, drivePath]
    expect(check({ senderId: 3, provider: 'gemini', model: '', files })).toBe('blocked')
    expect(marked).toEqual([])
    expect(check({ senderId: 3, provider: 'openai', model: '', files })).toBeNull()
    expect(check({ senderId: 4, provider: 'gemini', model: '', files: [localPath] })).toBeNull()
    expect(marked).toEqual([3])
  })

  it('forgets a window’s Drive material when its conversation starts over, and marks it again', () => {
    const { check, trackMaterials, mark, forgetMaterials, contents } = setup()
    const request = { senderId: contents.id, provider: 'gemini', model: '' }
    for (let i = 0; i < 20; i++) {
      trackMaterials(contents, [drivePath])
      expect(check(request)).toBe('blocked')
      forgetMaterials(contents.id)
      expect(check(request)).toBeNull()
    }
    // the window is followed once, however many conversations it had
    expect(contents.listenerCount('destroyed')).toBe(1)
    mark(contents)
    expect(check(request)).toBe('blocked')
    contents.emit('destroyed')
    expect(check(request)).toBeNull()
  })
})

describe('Solar Free and Drive (decision 0239 item 14)', () => {
  const drivePath = 'drive-cache/shared.docx'
  const consent = (personal: boolean, use: boolean, version = FREE_PARTNER_CONSENT_VERSION) => ({
    ...normalizeAiSettings({ provider: FREE_PARTNER_ID, providers: {} }),
    provider: FREE_PARTNER_ID,
    freePartnerDataConsent: { personal, use, version },
  })

  it('counts as a free connection only while both consents are on under the current wording', () => {
    expect(freeAiInUse(consent(true, true))).toBe(true)
    expect(solarFreeTrains(consent(true, true))).toBe(true)
    expect(freeAiInUse(consent(true, false))).toBe(false)
    expect(freeAiInUse(consent(false, true))).toBe(false)
    expect(freeAiInUse(consent(false, false))).toBe(false)
    expect(freeAiInUse(consent(true, true, '2026-01-01'))).toBe(false)
    expect(freeAiInUse({ ...consent(true, true), freePartnerDataConsent: undefined })).toBe(false)
    // the consents count for Solar Free only
    expect(freeAiInUse({ ...consent(true, true), provider: 'claude-code' })).toBe(false)
  })

  it('refuses a Drive document on Solar Free with both consents on, and reads them at every send', () => {
    let current = consent(true, true)
    const guard = createDriveRunGuard({
      documentOf: (id) => (id === 1 ? drivePath : null),
      isDrivePath: (path) => path === drivePath,
      refusal: (kind) => `blocked:${kind}`,
      solarFreeTrains: () => solarFreeTrains(current),
    })
    const request = { senderId: 1, provider: FREE_PARTNER_ID, model: 'solar-free' }
    expect(guard.check(request)).toBe('blocked:solar-free')
    // a document that is not from Drive goes through
    expect(guard.check({ ...request, senderId: 3 })).toBeNull()
    // turning one consent off lets the next send through
    current = consent(true, false)
    expect(guard.check(request)).toBeNull()
    current = consent(false, true)
    expect(guard.check(request)).toBeNull()
    current = consent(false, false)
    expect(guard.check(request)).toBeNull()
    current = consent(true, true)
    expect(guard.check(request)).toBe('blocked:solar-free')
    // the other free connections keep their own refusal, whatever Solar Free's consents
    expect(guard.check({ senderId: 1, provider: 'gemini', model: '' })).toBe('blocked:free-ai')
    expect(guard.check({ senderId: 1, provider: 'openrouter', model: 'x' })).toBeNull()
    // the person's own Upstage key is not Solar Free
    expect(guard.check({ senderId: 1, provider: 'upstage', model: 'solar-pro2' })).toBeNull()
  })

  it('a generated tab with Drive material is refused the same way', () => {
    const guard = createDriveRunGuard({
      documentOf: () => null,
      isDrivePath: (path) => path === drivePath,
      refusal: (kind) => `blocked:${kind}`,
      solarFreeTrains: () => true,
    })
    const contents = Object.assign(new EventEmitter(), { id: 2, isDestroyed: () => false })
    guard.trackMaterials(contents, [drivePath])
    expect(guard.check({ senderId: 2, provider: FREE_PARTNER_ID, model: 'solar-free' })).toBe(
      'blocked:solar-free',
    )
  })
})

describe('what a window or work without one holds', () => {
  const setup = () => {
    const tasks = new Map([
      ['holds', true],
      ['free', false],
    ])
    const guard = createDriveRunGuard({
      documentOf: (id) => (id === 1 ? 'made.docx' : null),
      isDrivePath: (path) => path === 'made.docx',
      refusal: () => 'blocked',
      taskHoldsDrive: (taskId) => tasks.get(taskId) ?? true,
    })
    const contents = Object.assign(new EventEmitter(), { id: 2, isDestroyed: () => false })
    return { ...guard, contents }
  }

  it('asks for the mark of the task, and refuses connections that train only', () => {
    const { check } = setup()
    const ask = (taskId: string, provider = 'gemini') => check({ taskId, provider, model: '' })
    expect(ask('holds')).toBe('blocked')
    expect(ask('nobody knows')).toBe('blocked')
    expect(ask('free')).toBeNull()
    expect(ask('holds', 'claude-code')).toBeNull()
  })

  it('knows a marked window until its conversation or the window is over', () => {
    const { mark, holdsMaterials, forgetMaterials, contents } = setup()
    expect(holdsMaterials(1)).toBe(true)
    expect(holdsMaterials(2)).toBe(false)
    for (let n = 0; n < 20; n += 1) {
      mark(contents)
      expect(holdsMaterials(2)).toBe(true)
      forgetMaterials(2)
      expect(holdsMaterials(2)).toBe(false)
    }
    expect(contents.listenerCount('destroyed')).toBe(1)
    mark(contents)
    contents.emit('destroyed')
    expect(holdsMaterials(2)).toBe(false)
  })
})
