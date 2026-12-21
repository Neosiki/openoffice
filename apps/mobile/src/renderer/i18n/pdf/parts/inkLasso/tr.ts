import type { zh } from './zh'

export const tr = {
  pdfInkLassoHint: 'Seçmek için kalemle etrafını çizin',
  pdfInkLassoMenu: 'Seçili el yazısı',
  pdfInkLassoFrame: 'Seçim, taşımak için sürükleyin',
  pdfInkLassoResize: 'Yeniden boyutlandır',
  pdfInkLassoRotate: 'Döndür',
  pdfInkLassoCopy: 'Kopyala',
  pdfInkLassoCut: 'Kes',
  pdfInkLassoPaste: 'Yapıştır',
  pdfInkLassoDelete: 'Sil',
  pdfInkLassoCopied: 'Kopyalandı',
  pdfInkLassoHasReplies: 'Yanıtı olan el yazısı yalnızca taşınabilir veya tamamen silinebilir',
} as const satisfies Record<keyof typeof zh, string>
