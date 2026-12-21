import type { zh } from './zh'

export const ms = {
  pdfInkLassoHint: 'Bulatkan dengan pen untuk memilih',
  pdfInkLassoMenu: 'Tulisan tangan dipilih',
  pdfInkLassoFrame: 'Pilihan, seret untuk alih',
  pdfInkLassoResize: 'Ubah saiz',
  pdfInkLassoRotate: 'Putar',
  pdfInkLassoCopy: 'Salin',
  pdfInkLassoCut: 'Potong',
  pdfInkLassoPaste: 'Tampal',
  pdfInkLassoDelete: 'Padam',
  pdfInkLassoCopied: 'Disalin',
  pdfInkLassoHasReplies: 'Tulisan tangan yang ada balasan hanya boleh dialih atau dipadam sepenuhnya',
} as const satisfies Record<keyof typeof zh, string>
