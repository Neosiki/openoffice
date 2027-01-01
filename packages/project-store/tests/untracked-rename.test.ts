import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ProjectStore } from '../src/store.js'

describe('fileRenamed from a path the store never tracked', () => {
  let tmpDir: string
  let store: ProjectStore

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'project-store-untracked-rename-'))
    store = new ProjectStore(tmpDir)
    store.ensureDefaultProject()
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('does not trash the destination chat when the source was never opened', () => {
    const dst = join(tmpDir, 'dst.docx')
    const ghost = join(tmpDir, 'ghost.docx')
    writeFileSync(dst, 'dest')
    writeFileSync(ghost, 'ghost')

    const ids = store.resolveChatForFile(dst)
    store.appendChatMessage(ids.projectId, ids.chatId, { role: 'user', text: 'keep me' })
    store.appendChatMessage(ids.projectId, ids.chatId, { role: 'assistant', text: 'ok' })

    store.fileRenamed(ghost, dst)

    const after = store.resolveChatForFile(dst)
    expect(after.chatId).toBe(ids.chatId)
    expect(store.loadChat(after.projectId, after.chatId).map((m) => m.text)).toEqual([
      'keep me',
      'ok',
    ])
    const trashDir = join(tmpDir, 'projects', '.trash')
    expect(existsSync(trashDir) ? readdirSync(trashDir) : []).toEqual([])
  })
})
