import type { zh } from './zh'

export const de = {
  pdfTapeTool: 'Klebeband',
  pdfTapeHint: 'Über Text ziehen, um ihn abzudecken',
  pdfTapeShowAll: 'Alles zeigen',
  pdfTapeCoverAll: 'Wieder abdecken',
  pdfTapeRemoveAll: 'Alle entfernen',
  pdfTapeRemoved: 'Klebestreifen entfernt: {n}',
  pdfTapeStrip: 'Klebestreifen {n}',
  pdfTapeCount: 'Klebestreifen: {n}',
} as const satisfies Record<keyof typeof zh, string>
