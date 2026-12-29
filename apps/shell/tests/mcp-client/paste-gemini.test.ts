import { expect, it } from 'vitest'
import { parseMcpPaste } from '../../src/main/mcp-client/paste'

it('reads the httpUrl of Gemini CLI settings as the address', () => {
  const result = parseMcpPaste(
    '{"mcpServers": {"docs": {"httpUrl": "https://example.com/mcp", "timeout": 5000}}}',
  )
  expect(result).toMatchObject({
    ok: true,
    servers: [
      {
        name: 'docs',
        kind: 'remote',
        url: 'https://example.com/mcp',
        problem: null,
        ignored: ['timeout'],
      },
    ],
  })
})

it('keeps url and serverUrl before it', () => {
  const read = (server: object) => {
    const result = parseMcpPaste(JSON.stringify({ mcpServers: { docs: server } }))
    return result.ok ? result.servers[0]!.url : null
  }
  expect(read({ url: 'https://a.example', httpUrl: 'https://b.example' })).toBe('https://a.example')
  expect(read({ serverUrl: 'https://c.example' })).toBe('https://c.example')
})
