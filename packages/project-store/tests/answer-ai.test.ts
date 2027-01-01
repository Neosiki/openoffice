import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ProjectStore } from '../src/store.js'

describe('whose answer a kept message is', () => {
  let tmpDir: string
  let store: ProjectStore

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'project-store-ai-'))
    store = new ProjectStore(tmpDir)
    store.ensureDefaultProject()
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('keeps the mark of an answer, and nothing where there is none', () => {
    store.appendChatMessage('default', 'c1', { role: 'user', text: 'q', ai: 'solar' })
    store.appendChatMessage('default', 'c1', { role: 'assistant', text: 'a', ai: 'solar' })
    store.appendChatMessage('default', 'c1', { role: 'assistant', text: 'b' })
    store.appendChatMessage('default', 'c1', {
      role: 'assistant',
      text: 'c',
      ai: 'other' as unknown as 'solar',
    })
    expect(store.loadChat('default', 'c1').map((m) => m.ai)).toEqual([
      undefined,
      'solar',
      undefined,
      undefined,
    ])
  })
})
