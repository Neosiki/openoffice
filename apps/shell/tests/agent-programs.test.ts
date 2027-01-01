import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bundledSkillFrom, type SkillLedger } from '@genoffice/cli/agent-skills'
import {
  anyProgramBroken,
  connectProgram,
  disconnectProgram,
  programLaunch,
  programRows,
  type ProgramEnv,
} from '../src/main/agent-programs'

/**
 * Settings → Integrations, one row per AI app: what [Connect] and [Disconnect]
 * write, on a throwaway home (GENOFFICE_HOME keeps the real APPDATA out).
 */
const skill = bundledSkillFrom(
  readFileSync(resolve(__dirname, '..', '..', '..', 'skills', 'ieumoffice', 'SKILL.md')),
)

let home: string
let e: ProgramEnv
let ledger: SkillLedger

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'agent-programs-'))
  e = {
    cliDir: '/opt/IeumOffice/resources/cli',
    platform: 'linux',
    env: { GENOFFICE_HOME: home },
    home,
  }
  ledger = {}
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

const json = (path: string) => JSON.parse(readFileSync(path, 'utf-8'))

describe('AI app rows', () => {
  it('writes the absolute launcher, never the bare command name', () => {
    expect(programLaunch(e)).toEqual({
      command: '/opt/IeumOffice/resources/cli/ieumoffice',
      args: ['mcp'],
    })
  })

  it('lists the apps whose folder exists, in table order', () => {
    expect(programRows(e, skill, ledger)).toEqual([])
    mkdirSync(join(home, '.cursor'))
    mkdirSync(join(home, '.config', 'Claude'), { recursive: true })
    mkdirSync(join(home, '.claude'))
    expect(programRows(e, skill, ledger).map((r) => [r.id, r.state])).toEqual([
      ['claude-desktop', 'notConnected'],
      ['claude-code', 'notConnected'],
      ['cursor', 'notConnected'],
    ])
  })

  it('connects Claude Desktop with the MCP entry alone', () => {
    mkdirSync(join(home, '.config', 'Claude'), { recursive: true })
    const row = connectProgram('claude-desktop', {}, e, skill, ledger)
    expect(row.state).toBe('connected')
    expect(row.skillsDir).toBeUndefined()
    expect(json(join(home, '.config', 'Claude', 'claude_desktop_config.json'))).toEqual({
      mcpServers: {
        ieumoffice: { command: '/opt/IeumOffice/resources/cli/ieumoffice', args: ['mcp'] },
      },
    })
  })

  it('connects Cursor with the entry and the shared skill, and disconnects the entry only', () => {
    mkdirSync(join(home, '.cursor'))
    const row = connectProgram('cursor', {}, e, skill, ledger)
    expect(row.state).toBe('connected')
    expect(row.skillsDir).toBe(join(home, '.agents', 'skills'))
    expect(json(join(home, '.cursor', 'mcp.json')).mcpServers.ieumoffice.args).toEqual(['mcp'])
    expect(existsSync(join(home, '.agents', 'skills', 'ieumoffice', 'SKILL.md'))).toBe(true)

    const after = disconnectProgram('cursor', e, skill, ledger)
    expect(after.state).toBe('notConnected')
    expect(json(join(home, '.cursor', 'mcp.json')).mcpServers).toEqual({})
    expect(existsSync(join(home, '.agents', 'skills', 'ieumoffice', 'SKILL.md'))).toBe(true)
  })

  it('leaves another program under our name alone unless told to replace it', () => {
    mkdirSync(join(home, '.cursor'))
    const file = join(home, '.cursor', 'mcp.json')
    writeFileSync(
      file,
      JSON.stringify({ mcpServers: { ieumoffice: { command: 'npx', args: ['x'] } } }),
    )
    const [row] = programRows(e, skill, ledger)
    expect(row).toMatchObject({ id: 'cursor', state: 'occupied', occupiedBy: 'npx' })
    expect(() => connectProgram('cursor', {}, e, skill, ledger)).toThrow('entry occupied')
    expect(disconnectProgram('cursor', e, skill, ledger).state).toBe('occupied')
    expect(json(file).mcpServers.ieumoffice.command).toBe('npx')
    expect(connectProgram('cursor', { replace: true }, e, skill, ledger).state).toBe('connected')
  })

  it('hands back the entry to paste when the file has comments', () => {
    mkdirSync(join(home, '.config', 'Code', 'User'), { recursive: true })
    const file = join(home, '.config', 'Code', 'User', 'mcp.json')
    writeFileSync(file, '{\n  // mine\n  "servers": {}\n}\n')
    const row = connectProgram('vscode', {}, e, skill, ledger)
    expect(row.state).toBe('manual')
    expect(JSON.parse(row.snippet!).servers.ieumoffice.type).toBe('stdio')
    expect(readFileSync(file, 'utf-8')).toBe('{\n  // mine\n  "servers": {}\n}\n')
  })

  it('one config that cannot be read costs that row alone', () => {
    mkdirSync(join(home, '.cursor', 'mcp.json'), { recursive: true })
    mkdirSync(join(home, '.codex', 'config.toml'), { recursive: true })
    mkdirSync(join(home, '.claude'))
    expect(programRows(e, skill, ledger).map((r) => [r.id, r.state])).toEqual([
      ['claude-code', 'notConnected'],
      ['codex', 'manual'],
      ['cursor', 'manual'],
    ])
    expect(anyProgramBroken(e)).toBe(false)
    expect(connectProgram('cursor', {}, e, skill, ledger).state).toBe('manual')
    expect(disconnectProgram('codex', e, skill, ledger).state).toBe('manual')
    expect(connectProgram('claude-code', {}, e, skill, ledger).state).toBe('connected')
  })

  it('an update keeps the off switch the person set, and the row reads connected with it', () => {
    mkdirSync(join(home, '.cursor'))
    const file = join(home, '.cursor', 'mcp.json')
    writeFileSync(
      file,
      JSON.stringify({
        mcpServers: { ieumoffice: { command: '/old/ieumoffice', args: ['mcp'], disabled: true } },
      }),
    )
    expect(programRows(e, skill, ledger)[0]!.state).toBe('update')
    expect(connectProgram('cursor', {}, e, skill, ledger).state).toBe('connected')
    expect(json(file).mcpServers.ieumoffice).toEqual({
      type: 'stdio',
      command: '/opt/IeumOffice/resources/cli/ieumoffice',
      args: ['mcp'],
      disabled: true,
    })
  })

  it('refuses an id that is not an AI app', () => {
    expect(() => connectProgram('agents', {}, e, skill, ledger)).toThrow('unknown program')
    expect(() => connectProgram('../../x', {}, e, skill, ledger)).toThrow('unknown program')
  })
})

describe('the Microsoft Store build', () => {
  /** <package folder with its version>/resources/cli, the app binary two levels up */
  const install = (version: string) => {
    const root = join(home, 'WindowsApps', `IeumOffice_${version}_x64__hash`)
    mkdirSync(join(root, 'resources', 'cli'), { recursive: true })
    writeFileSync(join(root, 'IeumOffice.exe'), '')
    return { root, cliDir: join(root, 'resources', 'cli') }
  }
  const store = (cliDir: string): ProgramEnv => ({
    ...e,
    cliDir,
    platform: 'win32',
    store: true,
    // the launcher's path has backslashes, which only Windows finds on disk
    exists: (path) => existsSync(path.replaceAll('\\', '/')),
  })
  const roaming = () => join(home, 'AppData', 'Roaming')

  it('hands over the entry instead of creating a file under AppData', () => {
    const env = store(install('1.0.0.0').cliDir)
    mkdirSync(join(roaming(), 'Code', 'User'), { recursive: true })
    // VS Code is found; Claude Desktop is not, so it gets no row
    expect(programRows(env, skill, ledger).map((r) => [r.id, r.state])).toEqual([
      ['vscode', 'manual'],
    ])
    const row = connectProgram('vscode', {}, env, skill, ledger)
    expect(row.state).toBe('manual')
    expect(JSON.parse(row.snippet!).servers.ieumoffice.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' })
    expect(existsSync(join(roaming(), 'Code', 'User', 'mcp.json'))).toBe(false)
  })

  it('rewrites an AppData config that exists in place, and takes the entry out again', () => {
    const env = store(install('1.0.0.0').cliDir)
    const dir = join(roaming(), 'Claude')
    const file = join(dir, 'claude_desktop_config.json')
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, '{\n  "theme": "dark"\n}\n')
    const { ino } = statSync(file, { bigint: true })
    expect(connectProgram('claude-desktop', {}, env, skill, ledger).state).toBe('connected')
    expect(json(file).theme).toBe('dark')
    expect(disconnectProgram('claude-desktop', env, skill, ledger).state).toBe('notConnected')
    expect(json(file)).toEqual({ theme: 'dark', mcpServers: {} })
    expect(statSync(file, { bigint: true }).ino).toBe(ino)
  })

  it('creates files outside AppData as every build does', () => {
    const env = store(install('1.0.0.0').cliDir)
    mkdirSync(join(home, '.cursor'))
    expect(connectProgram('cursor', {}, env, skill, ledger).state).toBe('connected')
  })

  it('notices that a Store update left the entry with a program that is gone', () => {
    const old = install('1.0.0.0')
    mkdirSync(join(home, '.cursor'))
    connectProgram('cursor', {}, store(old.cliDir), skill, ledger)
    expect(anyProgramBroken(store(old.cliDir))).toBe(false)

    const next = store(install('1.1.0.0').cliDir)
    expect(programRows(next, skill, ledger)[0]).toMatchObject({ state: 'update' })
    expect(anyProgramBroken(next)).toBe(false)
    rmSync(old.root, { recursive: true })
    expect(programRows(next, skill, ledger)[0]).toMatchObject({ state: 'update', broken: true })
    expect(anyProgramBroken(next)).toBe(true)
    expect(connectProgram('cursor', {}, next, skill, ledger).broken).toBeUndefined()
    expect(anyProgramBroken(next)).toBe(false)
  })
})
