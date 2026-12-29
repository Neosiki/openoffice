import type { zh } from './zh'

export const nl = {
  pdfTapeTool: 'Tape',
  pdfTapeHint: 'Sleep over tekst om die af te dekken',
  pdfTapeShowAll: 'Alles tonen',
  pdfTapeCoverAll: 'Weer afdekken',
  pdfTapeRemoveAll: 'Alles verwijderen',
  pdfTapeRemoved: 'Tape verwijderd: {n}',
  pdfTapeStrip: 'Tape {n}',
  pdfTapeCount: 'tape: {n}',
} as const satisfies Record<keyof typeof zh, string>
