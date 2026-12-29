import type { zh } from './zh'

export const id = {
  pdfFlowScanned: 'Halaman ini gambar hasil pindai tanpa teks.',
  pdfFlowUnreadable: 'Teks halaman ini tidak dapat dibaca dengan benar.',
  pdfFlowDoubtful: 'Urutan teks di halaman ini mungkin berbeda dari aslinya.',
  pdfFlowEmpty: 'Halaman ini kosong.',
  pdfFlowShowPage: 'Lihat halaman aslinya',
  pdfFlowPicture: 'Gambar',
  pdfFlowTable: 'Tabel',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
