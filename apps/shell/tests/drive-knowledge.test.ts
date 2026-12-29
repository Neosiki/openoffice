import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDriveRunGuard } from '../src/main/drive/drive-consent'
import { createDriveKnowledge } from '../src/main/drive/drive-knowledge'
import type { KbFile } from '../src/main/knowledge-base'

/**
 * A copy of a Google Drive file can be starred like any file. The knowledge
 * tools (home's questions, a project's tab, the Word panel) read starred files,
 * so what Drive files may not go to is kept here in main: a free connection
 * gets neither their names nor their text, and what another connection read
 * holds the window back from a free one afterwards (decisions 0085, 0217).
 */

const DRIVE = 'C:/data/drive-cache/f1/salaries.xlsx'
const LOCAL = 'C:/docs/lease.docx'
const isDriveCopy = (path: string): boolean => path.includes('/drive-cache/')

const file = (path: string): KbFile => ({
  path,
  folder: 'f',
  folderPath: 'C:/f',
  name: path.split('/').pop()!,
  ext: 'docx',
  sizeBytes: 10,
})

/** `freeIn`: a window whose AI is another one than the app's */
function setup(free: boolean, freeIn?: number) {
  const state = { free }
  const guard = createDriveRunGuard({
    documentOf: () => null,
    isDrivePath: isDriveCopy,
    refusal: () => 'blocked',
  })
  const knowledge = createDriveKnowledge({
    isDriveCopy,
    refusal: (window) => (state.free || window === freeIn ? 'not for a free AI' : null),
    trackMaterials: guard.trackMaterials,
  })
  const contents = Object.assign(new EventEmitter(), { id: 7, isDestroyed: () => false })
  const freeSend = () => guard.check({ senderId: 7, provider: 'gemini', model: '' })
  return { state, guard, knowledge, contents, freeSend }
}

describe('starred Drive copies on a free connection', () => {
  it('are listed without anything of theirs, so the AI knows only that some exist', () => {
    const { knowledge } = setup(true)
    const listed = knowledge.list([file(DRIVE), file(LOCAL)], 7)
    expect(listed).toHaveLength(2)
    expect(listed[0]!.withheld).toBe(true)
    expect(JSON.stringify(listed)).not.toContain('salaries')
    expect(JSON.stringify(listed)).not.toContain('drive-cache')
    expect(listed[1]).toEqual(file(LOCAL))
  })

  it('are left out of the search and refused to a read, with the reason', () => {
    const { knowledge } = setup(true)
    expect(knowledge.searchable([DRIVE, LOCAL], 7)).toEqual([LOCAL])
    expect(() => knowledge.assertReadable(DRIVE, 7)).toThrow('not for a free AI')
    expect(() => knowledge.assertReadable(LOCAL, 7)).not.toThrow()
  })

  it('go by the AI of the window that asks: a project may have a free one of its own', () => {
    const { knowledge } = setup(false, 9)
    expect(JSON.stringify(knowledge.list([file(DRIVE)], 9))).not.toContain('salaries')
    expect(knowledge.searchable([DRIVE], 9)).toEqual([])
    expect(() => knowledge.assertReadable(DRIVE, 9)).toThrow('not for a free AI')
    expect(knowledge.searchable([DRIVE], 7)).toEqual([DRIVE])
  })
})

describe('starred Drive copies on another connection', () => {
  it('are listed, searched and read like any starred file', () => {
    const { knowledge } = setup(false)
    expect(knowledge.list([file(DRIVE), file(LOCAL)], 7)).toEqual([file(DRIVE), file(LOCAL)])
    expect(knowledge.searchable([DRIVE, LOCAL], 7)).toEqual([DRIVE, LOCAL])
    expect(() => knowledge.assertReadable(DRIVE, 7)).not.toThrow()
  })

  it('hold the window back from a free connection once one was read or quoted', () => {
    const { knowledge, contents, freeSend, guard } = setup(false)
    knowledge.noteRead(contents, [LOCAL])
    expect(freeSend()).toBeNull()
    knowledge.noteRead(contents, [LOCAL, DRIVE])
    expect(freeSend()).toBe('blocked')
    expect(guard.check({ senderId: 7, provider: 'claude-code', model: '' })).toBeNull()
    expect(guard.check({ senderId: 8, provider: 'gemini', model: '' })).toBeNull()
  })
})

describe('shell wiring (src/main/index.ts needs a running Electron, so the text is pinned)', () => {
  const src = (path: string): string => readFileSync(join(__dirname, path), 'utf8')
  const index = src('../src/main/index.ts')
  const between = (start: string, end: string): string => {
    const at = index.indexOf(start)
    expect(at, start).toBeGreaterThan(0)
    return index.slice(at, index.indexOf(end, at + start.length)).replace(/\s+/g, ' ')
  }

  it('sends the list, the search and the read through it, and marks what was handed out', () => {
    expect(between("ipcMain.handle('kb:list'", "ipcMain.handle('kb:search'")).toContain(
      'driveService?.knowledge.list(files, event.sender.id)',
    )
    const search = between("ipcMain.handle('kb:search'", "ipcMain.handle('kb:read'")
    const filtered = search.indexOf('driveService?.knowledge.searchable(')
    expect(filtered).toBeGreaterThan(0)
    expect(search.indexOf('searchSavedKnowledgeWithProject(')).toBeGreaterThan(filtered)
    const marked = search.indexOf('driveService?.knowledge.noteRead( event.sender,')
    expect(marked).toBeGreaterThan(filtered)
    expect(search.indexOf('return hits')).toBeGreaterThan(marked)

    const read = between("ipcMain.handle('kb:read'", "ipcMain.handle('kb:new-conversation'")
    const refused = read.indexOf('driveService?.knowledge.assertReadable(path, owner)')
    const page = read.indexOf('readKnowledgeOrProjectPage(')
    const noted = read.indexOf('driveService?.knowledge.noteRead(event.sender, [path])')
    expect(refused).toBeGreaterThan(0)
    expect(page).toBeGreaterThan(refused)
    expect(noted).toBeGreaterThan(page)
    expect(read.indexOf('return page')).toBeGreaterThan(noted)
  })

  it('forgets on a new conversation only for home and a project’s own tab', () => {
    const handler = between(
      "ipcMain.handle('kb:new-conversation'",
      "ipcMain.handle('kb:create-document'",
    )
    expect(handler).toContain('projectWindowOf(event.sender.id)?.kind')
    expect(handler).toContain("if (kind === 'home' || kind === 'project')")
    expect(handler).toContain('driveService?.forgetMaterials(event.sender.id)')
  })

  it('asks the checks again for a tool result an ACP agent takes inside its turn, in all three', () => {
    const checks = {
      // this one ends the run as well (tested in docs' ai-turn.test.ts)
      '../../docs/src/main/ai-turn.ts': 'lateRefusal = refusalNow()',
      '../../sheets/src/main/sheets-main.ts': 'return checkedToolResult(',
      '../../slides/src/main/ai-ipc.ts': 'return checkedToolResult(',
    }
    for (const [path, check] of Object.entries(checks)) {
      const text = src(path)
      const at = text.indexOf('onAcpToolCall: async (toolCall')
      expect(at, path).toBeGreaterThan(0)
      expect(text.slice(at, at + 1200), path).toContain(check)
    }
  })

  it('marks a window that reads an attached Drive file, a Drive tool result, and a copy made of one', () => {
    const drive = src('../src/main/drive/drive-ipc.ts').replace(/\s+/g, ' ')
    expect(drive).toMatch(/sharedPathGrants\(\)\.onRead\(\(wcId, path\) => \{.*?trackMaterials\(/)
    expect(drive).toMatch(/if \(page\.ok\) runGuard\.mark\(event\.sender\)/)
    expect(drive).toContain('runGuard.trackMaterials(event.sender, res.paths)')
    expect(drive).toMatch(/found\.hits\.length > 0\) runGuard\.mark\(event\.sender\)/)
    expect(between('openCopy: (path, title, source) =>', 'queueHandoff:')).toContain(
      'driveService?.documents.madeOf(contents, [source])',
    )
  })
})
