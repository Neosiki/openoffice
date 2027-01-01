import { describe, expect, it } from 'vitest'
import {
  hideMcpUrlSecrets,
  omitMcpUrlSecrets,
  restoreMcpUrlSecrets,
  separateMcpUrlSecrets,
} from '../../src/main/mcp-client/url-secrets'

describe('a key in the address under the name of its service', () => {
  it.each([
    'tavilyApiKey',
    'exaApiKey',
    'exa_api_key',
    'x-access-token',
    'secret_key',
    'api_token',
  ])('is taken out of the address: %s', (name) => {
    const url = `https://mcp.example.com/mcp?profile=work&${name}=abc123`
    expect(hideMcpUrlSecrets(url)).not.toContain('abc123')
    expect(omitMcpUrlSecrets(url)).toBe('https://mcp.example.com/mcp?profile=work')
    const { url: kept, urlQuerySecrets } = separateMcpUrlSecrets(url)
    expect(kept).not.toContain('abc123')
    expect(restoreMcpUrlSecrets(kept, urlQuerySecrets)).toBe(url)
  })

  it('leaves names that hold no key', () => {
    const url = 'https://mcp.example.com/mcp?pageToken=1&keyword=tea&monkey=2&tools=a,b'
    expect(hideMcpUrlSecrets(url)).toBe(url)
  })
})
