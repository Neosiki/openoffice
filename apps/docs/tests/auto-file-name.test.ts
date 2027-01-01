import { describe, expect, it } from 'vitest'

import { sanitizeFileBaseName } from '../src/renderer/file-actions'

describe('sanitizeFileBaseName', () => {
  it('keeps an ordinary heading as the file base', () => {
    expect(sanitizeFileBaseName('Quarterly report')).toBe('Quarterly report')
  })

  it('declines Windows reserved names so the save keeps its Untitled name', () => {
    for (const reserved of ['CON', 'prn', 'AUX', 'nul', 'COM1', 'com9', 'LPT1', 'lpt9']) {
      expect(sanitizeFileBaseName(reserved)).toBeNull()
    }
    expect(sanitizeFileBaseName('My CON file')).toBe('My CON file')
    expect(sanitizeFileBaseName('com10')).toBe('com10')
  })

  it('never cuts a character in half at the length limit', () => {
    // the cut at 40 falls between the two halves of the emoji
    expect(sanitizeFileBaseName(`${'가'.repeat(39)}😀 회의`)).toBe('가'.repeat(39))
    expect(sanitizeFileBaseName('회의 😀')).toBe('회의 😀')
  })
})
