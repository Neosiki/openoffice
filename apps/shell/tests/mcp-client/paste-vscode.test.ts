import { describe, expect, it } from 'vitest'
import { parseMcpPaste, placeholderVariable } from '../../src/main/mcp-client/paste'

const SERVERS = {
  github: {
    type: 'http',
    url: 'https://api.example.com/mcp/',
    headers: { Authorization: 'Bearer ${input:github-pat}' },
  },
  search: { type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { KEY: '${input:search_key}' } },
}

describe('parseMcpPaste: the settings of VS Code', () => {
  it.each([
    ['mcp.json', { inputs: [{ id: 'github-pat', type: 'promptString' }], servers: SERVERS }],
    ['settings.json', { mcp: { servers: SERVERS } }],
  ])('reads the servers of %s', (_name, settings) => {
    const result = parseMcpPaste(JSON.stringify(settings))
    if (!result.ok) throw new Error(result.error)
    expect(result.servers).toMatchObject([
      { name: 'github', kind: 'remote', problem: null, keyNeeded: true, keyEnvVar: 'github-pat' },
      { name: 'search', kind: 'local', env: { KEY: '' }, envVars: { KEY: 'search_key' } },
    ])
    expect(result.servers[0]!.headers).toEqual({})
  })

  it('still takes a server that is called "servers" for one', () => {
    const result = parseMcpPaste('{"servers": {"command": "npx", "env": {"A": "1"}}}')
    expect(result).toMatchObject({ ok: true, servers: [{ name: 'servers', command: 'npx' }] })
  })

  it('reads the other placeholders as before', () => {
    expect(placeholderVariable('${env:KEY}')).toBe('KEY')
    expect(placeholderVariable('Bearer ${KEY}')).toBe('KEY')
    expect(placeholderVariable('plain')).toBeNull()
  })
})
