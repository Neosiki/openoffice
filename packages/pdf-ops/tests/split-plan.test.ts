import { describe, expect, it } from 'vitest'
import { formatSplitOutputNames, sanitizeSplitName } from '../src/split-plan'

describe('sanitizeSplitName reserved Windows device names', () => {
  it('rejects a bare device name', () => {
    expect(sanitizeSplitName('CON', 'fallback')).toBe('fallback')
  })

  it('rejects a device name followed by an extension, which Windows still reserves', () => {
    expect(sanitizeSplitName('aux.report', 'fallback')).toBe('fallback')
    expect(sanitizeSplitName('NUL.2024', 'fallback')).toBe('fallback')
    expect(sanitizeSplitName('com1.backup', 'fallback')).toBe('fallback')
  })

  it('keeps names that only start with a device name', () => {
    expect(sanitizeSplitName('console', 'fallback')).toBe('console')
    expect(sanitizeSplitName('aux-report', 'fallback')).toBe('aux-report')
  })

  it('never produces an output file named after a device', () => {
    const names = formatSplitOutputNames([{ pages: [1] }, { pages: [2] }], 'doc.pdf', {
      prefix: 'prn.final',
    })
    expect(names).toEqual(['document-1.pdf', 'document-2.pdf'])
  })
})
