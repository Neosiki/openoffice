import type { zh } from './zh'

export const pt = {
  pdfTapeTool: 'Fita',
  pdfTapeHint: 'Arraste sobre o texto para cobri-lo',
  pdfTapeShowAll: 'Mostrar tudo',
  pdfTapeCoverAll: 'Cobrir de novo',
  pdfTapeRemoveAll: 'Remover todas',
  pdfTapeRemoved: 'Fitas removidas: {n}',
  pdfTapeStrip: 'Fita {n}',
  pdfTapeCount: 'fita: {n}',
} as const satisfies Record<keyof typeof zh, string>
