import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { executeObsidianTool, type ObsidianVaultDeps } from '../src/main/mcp-client/obsidian-vault'

const deps: ObsidianVaultDeps = {
  isFileOpen: () => false,
  hasUnsavedChanges: () => false,
  parseFileToText: async (path) => ({ ok: true, text: await readFile(path, 'utf8') }),
  trashItem: async () => {},
}
const mac = (text: string) => text.normalize('NFD')

let root: string
let vaults: Array<{ name: string; path: string; enabled: boolean }>

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ieum-obsidian-mac-'))
  await mkdir(join(root, mac('회의')), { recursive: true })
  await writeFile(join(root, mac('회의'), `${mac('주간 회의록')}.md`), mac('# 안건\n\n예산 검토\n'))
  vaults = [{ name: 'Mac', path: root, enabled: true }]
})
afterEach(() => rm(root, { recursive: true, force: true }))

const call = async (tool: string, input: Record<string, unknown>) =>
  (await executeObsidianTool(tool, input, vaults as never, deps)).output.normalize('NFC')

describe('a vault from a Mac', () => {
  it('is searched by title and by text', async () => {
    expect(await call('search_notes', { query: '회의록' })).toContain('주간 회의록.md')
    const byText = await call('search_notes', { query: '예산' })
    expect(byText).toContain('주간 회의록.md')
    expect(byText).toContain('예산 검토')
  })

  it('lists the notes of a folder with a Korean name', async () => {
    expect(await call('list_notes', { folder: '회의' })).toContain('Found 1 note')
  })
})
