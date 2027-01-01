import { describe, expect, it } from 'vitest'
import { isOpenableLink } from '../src/shared/link-protocols'

describe('isOpenableLink', () => {
  it('knows web and mail addresses', () => {
    for (const target of ['https://example.com', 'HTTP://example.com', 'mailto:kim@example.com'])
      expect(isOpenableLink(target), target).toBe(true)
  })

  it('refuses places in the workbook, files and programs', () => {
    for (const target of [
      '#Sheet1!A1',
      'file:///C:/a.xlsx',
      'javascript:alert(1)',
      'httpfoo:x',
      'C:\\a.xlsx',
      '',
      null,
      undefined,
    ])
      expect(isOpenableLink(target), String(target)).toBe(false)
  })
})
