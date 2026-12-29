import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => process.cwd(), getPath: () => process.cwd() },
  dialog: {},
  shell: {},
}))

const { safeFileName } = await import('../src/main/documents')

it('keeps a document name away from the device names Windows reserves', () => {
  for (const reserved of ['CON', 'nul', 'Aux', 'COM1', 'lpt9', 'PRN.memo'])
    expect(safeFileName(reserved)).toBe(`_${reserved}`)
  expect(safeFileName('CON 회의')).toBe('CON 회의')
  expect(safeFileName('com10')).toBe('com10')
})
