import type { zh } from './zh'

export const fr = {
  pdfTapeTool: 'Ruban',
  pdfTapeHint: 'Glissez sur le texte pour le masquer',
  pdfTapeShowAll: 'Tout afficher',
  pdfTapeCoverAll: 'Masquer à nouveau',
  pdfTapeRemoveAll: 'Tout retirer',
  pdfTapeRemoved: 'Rubans retirés : {n}',
  pdfTapeStrip: 'Ruban {n}',
  pdfTapeCount: 'ruban : {n}',
} as const satisfies Record<keyof typeof zh, string>
