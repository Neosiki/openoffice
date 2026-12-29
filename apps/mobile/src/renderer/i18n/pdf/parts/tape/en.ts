import type { zh } from './zh'

export const en = {
  pdfTapeTool: 'Tape',
  pdfTapeHint: 'Drag over text to cover it',
  pdfTapeShowAll: 'Show all',
  pdfTapeCoverAll: 'Cover again',
  pdfTapeRemoveAll: 'Remove all',
  pdfTapeRemoved: 'Tape removed: {n}',
  pdfTapeStrip: 'Tape {n}',
  pdfTapeCount: 'tape: {n}',
} as const satisfies Record<keyof typeof zh, string>
