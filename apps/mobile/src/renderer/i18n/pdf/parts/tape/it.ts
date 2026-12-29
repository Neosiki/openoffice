import type { zh } from './zh'

export const it = {
  pdfTapeTool: 'Nastro',
  pdfTapeHint: 'Trascina sul testo per coprirlo',
  pdfTapeShowAll: 'Mostra tutto',
  pdfTapeCoverAll: 'Copri di nuovo',
  pdfTapeRemoveAll: 'Rimuovi tutto',
  pdfTapeRemoved: 'Nastri rimossi: {n}',
  pdfTapeStrip: 'Nastro {n}',
  pdfTapeCount: 'nastro: {n}',
} as const satisfies Record<keyof typeof zh, string>
