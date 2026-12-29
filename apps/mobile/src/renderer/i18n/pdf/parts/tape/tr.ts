import type { zh } from './zh'

export const tr = {
  pdfTapeTool: 'Bant',
  pdfTapeHint: 'Kapatmak için metnin üzerinden sürükleyin',
  pdfTapeShowAll: 'Tümünü göster',
  pdfTapeCoverAll: 'Yeniden kapat',
  pdfTapeRemoveAll: 'Tümünü çıkar',
  pdfTapeRemoved: 'Çıkarılan bant: {n}',
  pdfTapeStrip: 'Bant {n}',
  pdfTapeCount: 'bant: {n}',
} as const satisfies Record<keyof typeof zh, string>
