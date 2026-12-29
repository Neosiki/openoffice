import type { zh } from './zh'

export const he = {
  pdfTapeTool: 'סרט',
  pdfTapeHint: 'גררו על הטקסט כדי לכסות אותו',
  pdfTapeShowAll: 'הצגת הכול',
  pdfTapeCoverAll: 'כיסוי מחדש',
  pdfTapeRemoveAll: 'הסרת הכול',
  pdfTapeRemoved: 'סרטים שהוסרו: {n}',
  pdfTapeStrip: 'סרט {n}',
  pdfTapeCount: 'סרט: {n}',
} as const satisfies Record<keyof typeof zh, string>
