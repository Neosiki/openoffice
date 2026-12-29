import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd(), getPath: () => process.cwd() },
  dialog: {},
  shell: {},
}))

const { safeFileName } = await import('../src/main/documents')

describe('safeFileName', () => {
  it('never cuts a character in half at the length limit', () => {
    // 79 letters and an emoji, which is two UTF-16 units: the cut at 80 falls inside it
    const name = safeFileName(`${'a'.repeat(79)}😀 회의`)
    expect(name).not.toMatch(
      /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/,
    )
    expect(name.startsWith('a'.repeat(79))).toBe(true)
    expect(name.length).toBeLessThanOrEqual(80)
  })

  it('keeps a short title as it is', () => {
    expect(safeFileName('회의 😀 메모')).toBe('회의 😀 메모')
  })
})
