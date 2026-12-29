import type { zh } from './zh'

export const ms = {
  pdfTapeTool: 'Pita',
  pdfTapeHint: 'Seret di atas teks untuk menutupnya',
  pdfTapeShowAll: 'Tunjuk semua',
  pdfTapeCoverAll: 'Tutup semula',
  pdfTapeRemoveAll: 'Tanggalkan semua',
  pdfTapeRemoved: 'Pita ditanggalkan: {n}',
  pdfTapeStrip: 'Pita {n}',
  pdfTapeCount: 'pita: {n}',
} as const satisfies Record<keyof typeof zh, string>
