import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  mcpAgentIds,
  mcpAgentLabel,
  mcpAgentPresent,
  mcpConfigFile,
  mcpSnippet,
  readMcpEntry,
  removeMcpEntry,
  writeMcpEntry,
} from '../src/agent-mcp'
import type { McpLaunch } from '../src/mcp-launch'
import { tempDir } from './helpers'

const WIN_APP: McpLaunch = {
  command:
    'C:\\Users\\u\\AppData\\Local\\Programs\\IeumOffice\\resources\\cli\\..\\..\\IeumOffice.exe',
  args: [
    'C:\\Users\\u\\AppData\\Local\\Programs\\IeumOffice\\resources\\cli\\genoffice.cjs',
    'mcp',
  ],
  env: { ELECTRON_RUN_AS_NODE: '1' },
}

describe('Claude Desktop and VS Code as MCP targets', () => {
  it('are listed with their product names', () => {
    expect(mcpAgentIds()).toEqual([
      'claude-desktop',
      'claude-code',
      'codex',
      'cursor',
      'vscode',
      'gemini',
      'copilot',
      'opencode',
      'windsurf',
    ])
    expect(mcpAgentLabel('claude-desktop')).toBe('Claude Desktop')
    expect(mcpAgentLabel('vscode')).toBe('VS Code')
    expect(mcpAgentLabel('cursor')).toBe('Cursor')
  })

  it('keep their config where each system puts application data', () => {
    const home = '/home/u'
    const env = { GENOFFICE_HOME: home }
    expect(mcpConfigFile('claude-desktop', { env, home, platform: 'darwin' })).toBe(
      join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
    )
    expect(mcpConfigFile('vscode', { env, home, platform: 'darwin' })).toBe(
      join(home, 'Library', 'Application Support', 'Code', 'User', 'mcp.json'),
    )
    expect(mcpConfigFile('vscode', { env, home, platform: 'linux' })).toBe(
      join(home, '.config', 'Code', 'User', 'mcp.json'),
    )
    expect(
      mcpConfigFile('vscode', {
        env: { XDG_CONFIG_HOME: '/xdg' },
        home,
        platform: 'linux',
      }),
    ).toBe(join('/xdg', 'Code', 'User', 'mcp.json'))
    expect(mcpConfigFile('claude-desktop', { env, home, platform: 'win32' })).toBe(
      join(home, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json'),
    )
  })

  it('read APPDATA on Windows, but not under GENOFFICE_HOME', () => {
    const home = 'C:\\Users\\u'
    expect(mcpConfigFile('vscode', { env: { APPDATA: 'D:\\Roam' }, home, platform: 'win32' })).toBe(
      join('D:\\Roam', 'Code', 'User', 'mcp.json'),
    )
    expect(
      mcpConfigFile('vscode', {
        env: { APPDATA: 'D:\\Roam', GENOFFICE_HOME: home },
        home,
        platform: 'win32',
      }),
    ).toBe(join(home, 'AppData', 'Roaming', 'Code', 'User', 'mcp.json'))
  })

  it('find the Microsoft Store Claude Desktop in its package folder', () => {
    const home = tempDir()
    const env = { GENOFFICE_HOME: home }
    const roaming = join(home, 'AppData', 'Roaming', 'Claude')
    // the package exists but has never kept a roaming folder: the installer build's place
    mkdirSync(join(home, 'AppData', 'Local', 'Packages', 'Claude_pzs8sxrjxfjjc'), {
      recursive: true,
    })
    expect(mcpConfigFile('claude-desktop', { env, home, platform: 'win32' })).toBe(
      join(roaming, 'claude_desktop_config.json'),
    )
    const packaged = join(
      home,
      'AppData',
      'Local',
      'Packages',
      'Claude_pzs8sxrjxfjjc',
      'LocalCache',
      'Roaming',
      'Claude',
    )
    mkdirSync(packaged, { recursive: true })
    expect(mcpConfigFile('claude-desktop', { env, home, platform: 'win32' })).toBe(
      join(packaged, 'claude_desktop_config.json'),
    )
    expect(mcpAgentPresent('claude-desktop', { env, home, platform: 'win32' })).toBe(true)
  })

  it('count as present only when their folder exists', () => {
    const home = tempDir()
    const env = { GENOFFICE_HOME: home }
    expect(mcpAgentPresent('vscode', { env, home, platform: 'linux' })).toBe(false)
    expect(mcpAgentPresent('claude-desktop', { env, home, platform: 'linux' })).toBe(false)
    mkdirSync(join(home, '.config', 'Code', 'User'), { recursive: true })
    expect(mcpAgentPresent('vscode', { env, home, platform: 'linux' })).toBe(true)
    // a skill-table tool is still probed by its dotfolder
    expect(mcpAgentPresent('cursor', { env, home })).toBe(false)
    mkdirSync(join(home, '.cursor'))
    expect(mcpAgentPresent('cursor', { env, home })).toBe(true)
  })

  it('write the entry each app reads and keep the rest of the file', () => {
    const dir = tempDir()
    const vscode = join(dir, 'mcp.json')
    writeFileSync(
      vscode,
      `${JSON.stringify({ inputs: [{ id: 'key', type: 'promptString' }], servers: { other: { url: 'https://x.test/mcp' } } }, null, 2)}\n`,
    )
    writeMcpEntry('vscode', vscode, WIN_APP)
    const doc = JSON.parse(readFileSync(vscode, 'utf-8'))
    expect(doc.inputs).toEqual([{ id: 'key', type: 'promptString' }])
    expect(doc.servers.other).toEqual({ url: 'https://x.test/mcp' })
    expect(doc.servers.ieumoffice).toEqual({ type: 'stdio', ...WIN_APP })
    expect(readMcpEntry('vscode', vscode, WIN_APP).status).toBe('registered')

    const claude = join(dir, 'claude_desktop_config.json')
    writeFileSync(claude, `${JSON.stringify({ globalShortcut: 'Ctrl+Space' }, null, 2)}\n`)
    writeMcpEntry('claude-desktop', claude, WIN_APP)
    const desk = JSON.parse(readFileSync(claude, 'utf-8'))
    expect(desk.globalShortcut).toBe('Ctrl+Space')
    expect(desk.mcpServers.ieumoffice).toEqual(WIN_APP)
    expect(JSON.parse(mcpSnippet('vscode', WIN_APP))).toEqual({
      servers: { ieumoffice: { type: 'stdio', ...WIN_APP } },
    })
  })

  it('leave a VS Code file with comments for the person to edit', () => {
    const file = join(tempDir(), 'mcp.json')
    writeFileSync(file, '{\n  // my servers\n  "servers": {}\n}\n')
    expect(readMcpEntry('vscode', file, WIN_APP).status).toBe('manual')
  })
})

describe('what an edit leaves as it was', () => {
  const OURS: McpLaunch = { command: '/opt/IeumOffice/resources/cli/ieumoffice', args: ['mcp'] }

  it.each([
    ['tabs and CRLF', '{\r\n\t"a": 1,\r\n\t"mcpServers": {\r\n\t\t"x": {}\r\n\t}\r\n}\r\n'],
    ['four spaces, no final newline', '{\n    "mcpServers": {\n        "x": {}\n    }\n}'],
  ])('JSON layout: %s', (_name, original) => {
    const file = join(tempDir(), 'mcp.json')
    writeFileSync(file, original)
    writeMcpEntry('cursor', file, OURS)
    expect(readMcpEntry('cursor', file, OURS).status).toBe('registered')
    expect(removeMcpEntry('cursor', file)).toBe(true)
    expect(readFileSync(file, 'utf-8')).toBe(original)
  })

  it('leaves a JSON file with an integer JavaScript would round to the person', () => {
    const file = join(tempDir(), 'mcp.json')
    const original = '{ "id": 12345678901234567890, "mcpServers": {} }'
    writeFileSync(file, original)
    expect(readMcpEntry('cursor', file, OURS).status).toBe('manual')
    expect(() => writeMcpEntry('cursor', file, OURS)).toThrow()
    expect(readFileSync(file, 'utf-8')).toBe(original)
    // digits inside a string and fractions are safe
    writeFileSync(file, '{ "id": "12345678901234567890", "cost": 0.12345678901234568 }')
    expect(readMcpEntry('cursor', file, OURS).status).toBe('absent')
  })

  it('never rewrites a file that is not UTF-8, nor a server map of another shape', () => {
    const dir = tempDir()
    const toml = join(dir, 'config.toml')
    const bytes = Buffer.from([0x23, 0x20, 0xc7, 0xd1, 0xb1, 0xdb, 0x0a])
    writeFileSync(toml, bytes)
    expect(readMcpEntry('codex', toml, OURS).status).toBe('manual')
    expect(() => writeMcpEntry('codex', toml, OURS)).toThrow()
    expect(() => removeMcpEntry('codex', toml)).toThrow()
    expect(readFileSync(toml).equals(bytes)).toBe(true)

    const json = join(dir, 'mcp.json')
    writeFileSync(json, '{"mcpServers":[1]}')
    expect(readMcpEntry('cursor', json, OURS).status).toBe('manual')
    expect(() => writeMcpEntry('cursor', json, OURS)).toThrow()
    expect(readFileSync(json, 'utf-8')).toBe('{"mcpServers":[1]}')
  })

  it.each([
    'mcp_servers = { other = { command = "npx" } }\n',
    'mcp_servers.ieumoffice = { command = "npx" }\n',
    'mcp_servers.ieumoffice.command = "npx"\n',
    '[mcp_servers]\nieumoffice = { command = "npx" }\n',
    '[mcp_servers]\n"ieumoffice".command = "npx"\n',
    '["mcp_servers".ieumoffice]\ncommand = "npx"\n',
  ])(
    'TOML that a second [mcp_servers.ieumoffice] would break is for the person: %j',
    (original) => {
      const file = join(tempDir(), 'config.toml')
      writeFileSync(file, original)
      expect(readMcpEntry('codex', file, OURS).status).toBe('manual')
      expect(() => writeMcpEntry('codex', file, OURS)).toThrow()
      expect(readFileSync(file, 'utf-8')).toBe(original)
    },
  )

  it('TOML: other servers under [mcp_servers] do not get in the way', () => {
    const file = join(tempDir(), 'config.toml')
    writeFileSync(file, '[mcp_servers]\nother = { command = "npx" }\n\n[x]\nieumoffice = 1\n')
    expect(readMcpEntry('codex', file, OURS).status).toBe('absent')
  })

  it('TOML: comments after our table, blank runs and CRLF survive install and uninstall', () => {
    const file = join(tempDir(), 'config.toml')
    const before = '# mine\r\nmodel = "x"\r\n\r\n\r\n\r\n'
    const after = '# the other server\r\n[mcp_servers.other]\r\ncommand = "npx"\r\n'
    writeFileSync(
      file,
      `${before}[mcp_servers.ieumoffice]\r\ncommand = "/old/ieumoffice"\r\nargs = ["mcp"]\r\n\r\n${after}`,
    )
    expect(readMcpEntry('codex', file, OURS).status).toBe('stale')
    writeMcpEntry('codex', file, WIN_APP)
    const text = readFileSync(file, 'utf-8')
    expect(text.startsWith(before + after)).toBe(true)
    expect(text.replaceAll('\r\n', '')).not.toContain('\n')
    expect(readMcpEntry('codex', file, WIN_APP).status).toBe('registered')
    expect(removeMcpEntry('codex', file)).toBe(true)
    expect(readFileSync(file, 'utf-8')).toBe(before + after)
  })

  it('in place: the same file is rewritten, longer or shorter, and none is created', () => {
    const dir = tempDir()
    const file = join(dir, 'mcp.json')
    const original = '{\n  "mcpServers": {}\n}\n'
    writeFileSync(file, original)
    const { ino } = statSync(file, { bigint: true })
    writeMcpEntry('cursor', file, OURS, { inPlace: true })
    expect(readMcpEntry('cursor', file, OURS).status).toBe('registered')
    removeMcpEntry('cursor', file, { inPlace: true })
    expect(readFileSync(file, 'utf-8')).toBe(original)
    expect(statSync(file, { bigint: true }).ino).toBe(ino)
    expect(() => writeMcpEntry('cursor', join(dir, 'no.json'), OURS, { inPlace: true })).toThrow()
    expect(readdirSync(dir)).toEqual(['mcp.json'])
  })
})

describe('a config that cannot be read', () => {
  it.each(['cursor', 'codex', 'claude-desktop'] as const)('%s: is for the person', (id) => {
    // a folder of that name fails to read on every system, as a file of another account does
    const file = join(tempDir(), 'config')
    mkdirSync(file)
    expect(readMcpEntry(id, file, WIN_APP)).toEqual({ status: 'manual', command: null })
    expect(() => writeMcpEntry(id, file, WIN_APP)).toThrow('cannot be read')
    expect(() => removeMcpEntry(id, file)).toThrow('cannot be read')
  })
})

describe('what a person added to our entry', () => {
  const NEXT: McpLaunch = { command: '/new/ieumoffice', args: ['mcp'] }
  const oldWin = {
    command: 'C:\\old\\IeumOffice.exe',
    args: ['C:\\old\\resources\\cli\\genoffice.cjs', 'mcp', '--compact-schemas'],
  }
  const roundTrip = (id: 'cursor' | 'copilot' | 'opencode', entry: object, launch: McpLaunch) => {
    const file = join(tempDir(), 'config.json')
    const key = id === 'opencode' ? 'mcp' : 'mcpServers'
    writeFileSync(file, JSON.stringify({ [key]: { ieumoffice: entry, other: { url: 'x' } } }))
    expect(readMcpEntry(id, file, launch).status).toBe('stale')
    writeMcpEntry(id, file, launch)
    expect(readMcpEntry(id, file, launch).status).toBe('registered')
    const map = JSON.parse(readFileSync(file, 'utf-8'))[key]
    expect(map.other).toEqual({ url: 'x' })
    return map.ieumoffice
  }

  it('JSON: an update changes only what starts the server', () => {
    const added = { disabled: true, alwaysAllow: ['docx_read'] }
    const old = {
      type: 'stdio',
      ...oldWin,
      env: { ELECTRON_RUN_AS_NODE: '1', HTTPS_PROXY: 'http://p' },
      ...added,
    }
    expect(roundTrip('cursor', old, WIN_APP)).toEqual({
      type: 'stdio',
      command: WIN_APP.command,
      args: [...WIN_APP.args, '--compact-schemas'],
      env: { ELECTRON_RUN_AS_NODE: '1', HTTPS_PROXY: 'http://p' },
      ...added,
    })
    // our own variable goes when the new launch has none
    expect(roundTrip('cursor', old, NEXT)).toEqual({
      type: 'stdio',
      command: '/new/ieumoffice',
      args: ['mcp', '--compact-schemas'],
      env: { HTTPS_PROXY: 'http://p' },
      ...added,
    })
  })

  it('JSON: a tool list and an off switch we write by default stay as the person set them', () => {
    expect(
      roundTrip(
        'copilot',
        { type: 'local', command: '/old/ieumoffice', args: ['mcp'], tools: ['docx_read'] },
        NEXT,
      ),
    ).toEqual({ type: 'local', command: '/new/ieumoffice', args: ['mcp'], tools: ['docx_read'] })
    expect(
      roundTrip(
        'opencode',
        { type: 'local', command: ['/old/ieumoffice', 'mcp'], enabled: false },
        WIN_APP,
      ),
    ).toEqual({
      type: 'local',
      command: [WIN_APP.command, ...WIN_APP.args],
      enabled: false,
      environment: { ELECTRON_RUN_AS_NODE: '1' },
    })
  })

  it('JSON: additions do not make a working entry look outdated', () => {
    const file = join(tempDir(), 'mcp.json')
    const entry = { ...WIN_APP, env: { ...WIN_APP.env, A: 'b' }, disabled: true }
    writeFileSync(file, JSON.stringify({ mcpServers: { ieumoffice: entry } }))
    expect(readMcpEntry('cursor', file, WIN_APP).status).toBe('registered')
    // a missing or other value of what starts it does
    writeFileSync(
      file,
      JSON.stringify({ mcpServers: { ieumoffice: { ...entry, env: { A: 'b' } } } }),
    )
    expect(readMcpEntry('cursor', file, WIN_APP).status).toBe('stale')
  })

  it('JSON: another program’s entry is replaced whole', () => {
    const file = join(tempDir(), 'mcp.json')
    writeFileSync(
      file,
      JSON.stringify({ mcpServers: { ieumoffice: { command: 'npx', env: { KEY: 'k' }, x: 1 } } }),
    )
    writeMcpEntry('cursor', file, NEXT)
    expect(JSON.parse(readFileSync(file, 'utf-8')).mcpServers.ieumoffice).toEqual({
      type: 'stdio',
      ...NEXT,
    })
  })

  const TOML_OLD =
    'model = "x"\n\n[mcp_servers.ieumoffice]\nenabled = false # off for now\n' +
    'command = "C:\\\\old\\\\IeumOffice.exe"\n' +
    'args = [\n  "C:\\\\old\\\\#1\\\\genoffice.cjs", # the server\n  \'mcp\',\n  "--compact-schemas",\n]\n' +
    'enabled_tools = [\n  "docx_read",\n]\n\n' +
    '[mcp_servers.ieumoffice.env]\nELECTRON_RUN_AS_NODE = "1"\nHTTPS_PROXY = "http://p"\n\n' +
    '[mcp_servers.ieumoffice.tools.docx_read]\napproval_mode = "approve"\n\n' +
    '[mcp_servers.other]\ncommand = "npx"\n'
  const REST = 'model = "x"\n\n[mcp_servers.other]\ncommand = "npx"\n'

  it.each(['\n', '\r\n'])('TOML: switch, tool rules, variables and arguments stay (%j)', (eol) => {
    const file = join(tempDir(), 'config.toml')
    writeFileSync(file, TOML_OLD.replaceAll('\n', eol))
    expect(readMcpEntry('codex', file, WIN_APP)).toEqual({
      status: 'stale',
      command: 'C:\\old\\IeumOffice.exe',
    })
    writeMcpEntry('codex', file, WIN_APP)
    const expected =
      `${REST}\n[mcp_servers.ieumoffice]\ncommand = ${JSON.stringify(WIN_APP.command)}\n` +
      `args = ${JSON.stringify([...WIN_APP.args, '--compact-schemas'])}\n` +
      'enabled = false # off for now\nenabled_tools = [\n  "docx_read",\n]\n\n' +
      '[mcp_servers.ieumoffice.env]\nELECTRON_RUN_AS_NODE = "1"\nHTTPS_PROXY = "http://p"\n\n' +
      '[mcp_servers.ieumoffice.tools.docx_read]\napproval_mode = "approve"\n'
    expect(readFileSync(file, 'utf-8')).toBe(expected.replaceAll('\n', eol))
    expect(readMcpEntry('codex', file, WIN_APP).status).toBe('registered')
    // written again it does not change
    writeMcpEntry('codex', file, WIN_APP)
    expect(readFileSync(file, 'utf-8')).toBe(expected.replaceAll('\n', eol))
    expect(removeMcpEntry('codex', file)).toBe(true)
    expect(readFileSync(file, 'utf-8')).toBe(REST.replaceAll('\n', eol))
  })

  it('TOML: an environment written inside the table is never defined twice', () => {
    const file = join(tempDir(), 'config.toml')
    const inline = (env: string) =>
      `[mcp_servers.ieumoffice]\ncommand = "C:\\\\old\\\\IeumOffice.exe"\nargs = ["C:\\\\old\\\\genoffice.cjs", "mcp"]\n${env}\n`
    writeFileSync(file, inline('env = { ELECTRON_RUN_AS_NODE = "1", A = "b" }'))
    writeMcpEntry('codex', file, WIN_APP)
    const text = readFileSync(file, 'utf-8')
    expect(text).toContain('env = { ELECTRON_RUN_AS_NODE = "1", A = "b" }')
    expect(text).not.toContain('ieumoffice.env]')
    expect(readMcpEntry('codex', file, WIN_APP).status).toBe('registered')

    const without = inline('env = { A = "b" }')
    writeFileSync(file, without)
    expect(readMcpEntry('codex', file, WIN_APP).status).toBe('manual')
    expect(() => writeMcpEntry('codex', file, WIN_APP)).toThrow()
    expect(readFileSync(file, 'utf-8')).toBe(without)
  })

  it('TOML: another program’s table is replaced whole', () => {
    const file = join(tempDir(), 'config.toml')
    writeFileSync(
      file,
      '[mcp_servers.ieumoffice]\ncommand = "npx"\nx = 1\n\n[mcp_servers.ieumoffice.env]\nKEY = "k"\n',
    )
    writeMcpEntry('codex', file, NEXT)
    expect(readFileSync(file, 'utf-8')).toBe(mcpSnippet('codex', NEXT))
  })
})
