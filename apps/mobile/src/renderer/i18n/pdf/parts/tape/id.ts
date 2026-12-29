import type { zh } from './zh'

export const id = {
  pdfTapeTool: 'Selotip',
  pdfTapeHint: 'Geser di atas teks untuk menutupinya',
  pdfTapeShowAll: 'Tampilkan semua',
  pdfTapeCoverAll: 'Tutup lagi',
  pdfTapeRemoveAll: 'Lepas semua',
  pdfTapeRemoved: 'Selotip dilepas: {n}',
  pdfTapeStrip: 'Selotip {n}',
  pdfTapeCount: 'selotip: {n}',
} as const satisfies Record<keyof typeof zh, string>
