import type { zh } from './zh'

export const id = {
  pdfInkLassoHint: 'Lingkari dengan pena untuk memilih',
  pdfInkLassoMenu: 'Tulisan tangan terpilih',
  pdfInkLassoFrame: 'Pilihan, seret untuk memindahkan',
  pdfInkLassoResize: 'Ubah ukuran',
  pdfInkLassoRotate: 'Putar',
  pdfInkLassoCopy: 'Salin',
  pdfInkLassoCut: 'Potong',
  pdfInkLassoPaste: 'Tempel',
  pdfInkLassoDelete: 'Hapus',
  pdfInkLassoCopied: 'Disalin',
  pdfInkLassoHasReplies: 'Tulisan tangan yang punya balasan hanya bisa dipindah atau dihapus utuh',
} as const satisfies Record<keyof typeof zh, string>
