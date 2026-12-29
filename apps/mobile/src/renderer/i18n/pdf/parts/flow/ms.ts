import type { zh } from './zh'

export const ms = {
  pdfFlowScanned: 'Halaman ini ialah imej imbasan tanpa teks.',
  pdfFlowUnreadable: 'Teks halaman ini tidak dapat dibaca dengan betul.',
  pdfFlowDoubtful: 'Susunan teks pada halaman ini mungkin berbeza daripada asal.',
  pdfFlowEmpty: 'Halaman ini kosong.',
  pdfFlowShowPage: 'Lihat halaman asal',
  pdfFlowPicture: 'Gambar',
  pdfFlowTable: 'Jadual',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
