import { describe, expect, it } from 'vitest'
import { linkFromInput, linkInputKind } from '../src/renderer/document/link-input'

describe('linkFromInput', () => {
  it('puts https:// before a host that names no scheme', () => {
    expect(linkFromInput('example.com')).toBe('https://example.com')
    expect(linkFromInput('  example.com/b  ')).toBe('https://example.com/b')
  })

  it('puts https:// before a host:port address, which is not a URL scheme', () => {
    expect(linkFromInput('localhost:5173')).toBe('https://localhost:5173')
    expect(linkFromInput('www.example.com:8080/docs')).toBe('https://www.example.com:8080/docs')
    expect(linkInputKind('localhost:5173')).toBe('opens')
    expect(linkInputKind('www.example.com:8080/docs')).toBe('opens')
  })

  it('keeps an address that already names a scheme', () => {
    expect(linkFromInput('https://example.com:8080')).toBe('https://example.com:8080')
    expect(linkFromInput('mailto:someone@example.com')).toBe('mailto:someone@example.com')
    expect(linkInputKind('javascript:alert(1)')).toBe('kept')
  })
})
