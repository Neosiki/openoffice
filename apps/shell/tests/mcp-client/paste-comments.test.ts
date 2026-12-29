import { describe, expect, it } from 'vitest'
import { parseMcpPaste } from '../../src/main/mcp-client/paste'

describe('parseMcpPaste: JSON with comments', () => {
  it('reads settings with comments', () => {
    const result = parseMcpPaste(`// put this in your settings
{
  "mcpServers": {
    /* the address of
       the server */
    "docs": {
      "url": "https://example.com/mcp?a=1//2", // not a comment inside quotes
      "headers": { "X-Note": "a, ] \\" /* kept */" }
    }
  }
}`)
    if (!result.ok) throw new Error(result.error)
    expect(result.servers).toMatchObject([{ name: 'docs', url: 'https://example.com/mcp?a=1//2' }])
    expect(result.servers[0]!.headers).toEqual({ 'X-Note': 'a, ] " /* kept */' })
  })

  it('names the line of a real mistake, counted with the comments', () => {
    expect(parseMcpPaste('{\n  // one\n  "a": {,}\n}')).toMatchObject({ ok: false, line: 3 })
  })

  it('still reads TOML whose values hold slashes', () => {
    const result = parseMcpPaste("[mcp_servers.docs]\nurl = 'https://example.com/mcp'")
    expect(result).toMatchObject({ ok: true, servers: [{ url: 'https://example.com/mcp' }] })
  })
})
