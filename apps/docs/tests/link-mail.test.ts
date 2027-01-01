import { describe, expect, it } from 'vitest'
import { linkTarget } from '../src/renderer/editor/link-actions'

describe('a mail link', () => {
  it('goes to the mail program', () => {
    expect(linkTarget('mailto:kim@example.com')).toEqual({
      kind: 'external',
      url: 'mailto:kim@example.com',
    })
    expect(linkTarget(' MAILTO:kim@example.com?subject=%EB%AC%B8%EC%9D%98 ')).toEqual({
      kind: 'external',
      url: 'MAILTO:kim@example.com?subject=%EB%AC%B8%EC%9D%98',
    })
  })

  it('is none without an address', () => {
    expect(linkTarget('mailto:')).toBeNull()
    expect(linkTarget('mailto:kim')).toBeNull()
  })
})
