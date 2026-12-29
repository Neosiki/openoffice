import type { zh } from './zh'

export const cs = {
  pdfTapeTool: 'Páska',
  pdfTapeHint: 'Přejetím přes text ho zakryjete',
  pdfTapeShowAll: 'Zobrazit vše',
  pdfTapeCoverAll: 'Znovu zakrýt',
  pdfTapeRemoveAll: 'Odlepit vše',
  pdfTapeRemoved: 'Odlepené pásky: {n}',
  pdfTapeStrip: 'Páska {n}',
  pdfTapeCount: 'páska: {n}',
} as const satisfies Record<keyof typeof zh, string>
