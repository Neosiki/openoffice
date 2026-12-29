import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@genoffice/ai-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider')>()),
  analyzeMediaWithProvider: vi.fn(),
  generateImageWithProvider: vi.fn(),
  streamForProvider: vi.fn(),
}))

import {
  analyzeMediaWithProvider,
  generateImageWithProvider,
  setCodexImageGenerationAvailable,
  streamForProvider,
} from '@genoffice/ai-provider'
import { setAiRunGuard, type AiRunGuardInput } from '@genoffice/electron-utils/ai-run-guard'
import { registerCodexImageGenerator } from '../src/codex-image-generator'
import { analyzeMediaTool, generateImageTool } from '../src/media-tools'
import type { AiToolCallContext } from '../src/tool-routing'
import { dataUrl, keyMedia, status, tempDir, writeSettings } from './routing-helpers'

/**
 * The media tools choose a provider of their own, so the shell's checks are asked
 * about the one that would get the content, not about the chat's.
 */

const vendors = [analyzeMediaWithProvider, generateImageWithProvider, streamForProvider].map((f) =>
  vi.mocked(f),
)
const codex = vi.fn()
const PNG = new Uint8Array([137, 80, 78, 71])
const claudeReady: AiToolCallContext = {
  path: 'screen',
  statuses: { 'claude-code': status('claude-code', 'ready') },
}
const owner = { senderId: 7 }
const picture = { mediaUrls: [dataUrl(8)], requirements: 'What is this?' }

let asked: AiRunGuardInput[]
/** Gemini and an OpenRouter `:free` model are refused, like for a window with Drive content */
const guard = (input: AiRunGuardInput) => {
  asked.push(input)
  return input.provider === 'gemini' || input.model.endsWith(':free') ? 'not for this one' : null
}

beforeEach(() => {
  asked = []
  for (const vendor of vendors) vendor.mockReset()
  codex.mockReset().mockResolvedValue({ kind: 'image', bytes: PNG, mime: 'image/png' })
  vi.mocked(analyzeMediaWithProvider).mockResolvedValue('a square')
  vi.mocked(generateImageWithProvider).mockResolvedValue({ bytes: PNG, mime: 'image/png' })
  vi.mocked(streamForProvider).mockImplementation(async (_p, _c, _s, _m, _t, _x, cb) => {
    cb.onDelta('a square')
  })
  setAiRunGuard('drive', guard)
})
afterEach(() => {
  setAiRunGuard('drive', null)
  setCodexImageGenerationAvailable(false)
  registerCodexImageGenerator(null)
})
const nothingLeft = () => {
  for (const vendor of vendors) expect(vendor).not.toHaveBeenCalled()
}

describe('looking at pictures, video and sound', () => {
  it('refuses the key provider that would get them, though the chat runs on another one', async () => {
    for (const [selection, mime] of [
      ['analysisProvider', 'image/png'],
      ['videoAnalysisProvider', 'video/mp4'],
    ] as const) {
      const media = keyMedia({ [selection]: 'gemini' }, 'gemini')
      const r = await analyzeMediaTool(
        writeSettings({ provider: 'claude-code', media }),
        { ...picture, mediaUrls: [dataUrl(8, mime)] },
        { context: claudeReady, owner },
      )
      expect(r).toEqual({ error: 'not for this one' })
    }
    expect(asked).toEqual([
      { ...owner, provider: 'gemini', model: 'gemini-analysis', files: [] },
      { ...owner, provider: 'gemini', model: 'gemini-analysis', files: [] },
    ])
    nothingLeft()
  })

  it('refuses the chat’s own free model when it is the one shown the picture', async () => {
    const providers = { openrouter: { apiKey: 'k', model: 'google/gemma-4-31b-it:free' } }
    const r = await analyzeMediaTool(
      writeSettings({ provider: 'openrouter', providers }),
      picture,
      { context: { path: 'screen' }, owner },
    )
    expect(r).toEqual({ error: 'not for this one' })
    nothingLeft()
  })

  it('lets another provider have them', async () => {
    const r = await analyzeMediaTool(writeSettings(), picture, { context: claudeReady, owner })
    expect(r).toEqual({ text: 'a square' })
    expect(asked).toMatchObject([{ provider: 'claude-code', senderId: 7 }])
  })

  it('names the files of the PC that go along', async () => {
    const dir = join(tempDir(), 'docs')
    mkdirSync(dir)
    const file = join(dir, 'plan.png')
    writeFileSync(file, PNG)
    const settings = writeSettings({
      media: keyMedia({ analysisProvider: 'openai' }, 'openai'),
    })
    await analyzeMediaTool(
      settings,
      { ...picture, mediaUrls: [dataUrl(8), file] },
      { owner, mediaRoots: [dir] },
    )
    expect(asked[0]!.files).toEqual([file])
    expect(analyzeMediaWithProvider).toHaveBeenCalledTimes(1)
  })
})

describe('making pictures', () => {
  const gemini = () => writeSettings({ media: keyMedia({ imageProvider: 'gemini' }, 'gemini') })

  it('refuses the key provider that would get the prompt or the edited picture', async () => {
    for (const referenceImageUrls of [undefined, [dataUrl(8)]]) {
      const r = await generateImageTool(gemini(), { prompt: 'x', referenceImageUrls }, { owner })
      expect(r).toEqual({ error: 'not for this one' })
    }
    expect(asked).toMatchObject([
      { provider: 'gemini', model: 'gemini-image' },
      { provider: 'gemini', model: 'gemini-image' },
    ])
    nothingLeft()
  })

  it('refuses the key provider a request falls to while the chosen subscription is not there', async () => {
    const media = keyMedia({ imageProvider: 'codex' }, 'gemini')
    const r = await generateImageTool(writeSettings({ media }), { prompt: 'x' }, { owner })
    expect(r).toEqual({ error: 'not for this one' })
    nothingLeft()
  })

  it('makes them on a subscription and on another key provider', async () => {
    setCodexImageGenerationAvailable(true)
    registerCodexImageGenerator({ generate: codex, models: async () => [] })
    const context: AiToolCallContext = {
      path: 'screen',
      statuses: { codex: status('codex', 'ready') },
    }
    const onCodex = await generateImageTool(writeSettings(), { prompt: 'x' }, { context, owner })
    expect(onCodex.url).toMatch(/^file:/)
    const media = keyMedia({ imageProvider: 'openai' }, 'openai')
    const onKey = await generateImageTool(writeSettings({ media }), { prompt: 'x' }, { owner })
    expect(onKey.url).toMatch(/^file:/)
    expect(asked.map(({ provider }) => provider)).toEqual(['codex', 'openai'])
  })

  it('asks as a task nobody knows when the caller names no owner, so a forgotten one is refused', async () => {
    await generateImageTool(gemini(), { prompt: 'x' })
    expect(asked).toMatchObject([{ taskId: '', provider: 'gemini' }])
  })

  it('does not ask for the command line, whose process has no screens', async () => {
    const context: AiToolCallContext = { path: 'headless' }
    const r = await generateImageTool(gemini(), { prompt: 'x' }, { context })
    expect(r.url).toMatch(/^file:/)
    expect(asked).toEqual([])
  })
})

describe('the screens', () => {
  const root = fileURLToPath(new URL('../../../apps/', import.meta.url))
  const CALLERS = [
    'docs/src/main/docs-main.ts',
    'epub/src/main/ai-image.ts',
    'html/src/main/html-main.ts',
    'hwp/src/main/ai-image.ts',
    'image/src/main/ai-image.ts',
    'markdown/src/main/markdown-main.ts',
    'mindmap/src/main/ai-image.ts',
    'pdf/src/main/pdf-main.ts',
    'sheets/src/main/sheets-main.ts',
    'slides/src/main/ai-ipc.ts',
    'whiteboard/src/main/ai-image.ts',
  ]

  it('all say which window asks', () => {
    for (const path of CALLERS) {
      const text = readFileSync(join(root, path), 'utf8')
      const calls = text.match(/(?:generateImageTool|analyzeMediaTool|runAiTurn)\(/g)?.length ?? 0
      const owners = text.match(/owner: \{ senderId(?:: [\w.]+)? \}/g)?.length ?? 0
      expect(calls, path).toBeGreaterThan(0)
      expect(owners, path).toBe(calls)
    }
  })
})
