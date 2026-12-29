import type { zh } from './zh'

export const pl = {
  pdfTapeTool: 'Taśma',
  pdfTapeHint: 'Przeciągnij po tekście, aby go zakryć',
  pdfTapeShowAll: 'Pokaż wszystko',
  pdfTapeCoverAll: 'Zakryj ponownie',
  pdfTapeRemoveAll: 'Odklej wszystkie',
  pdfTapeRemoved: 'Odklejone taśmy: {n}',
  pdfTapeStrip: 'Taśma {n}',
  pdfTapeCount: 'taśma: {n}',
} as const satisfies Record<keyof typeof zh, string>
