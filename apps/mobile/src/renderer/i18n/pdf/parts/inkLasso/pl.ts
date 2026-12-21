import type { zh } from './zh'

export const pl = {
  pdfInkLassoHint: 'Obrysuj piórem to, co chcesz zaznaczyć',
  pdfInkLassoMenu: 'Zaznaczone pismo',
  pdfInkLassoFrame: 'Zaznaczenie, przeciągnij, aby przenieść',
  pdfInkLassoResize: 'Zmień rozmiar',
  pdfInkLassoRotate: 'Obróć',
  pdfInkLassoCopy: 'Kopiuj',
  pdfInkLassoCut: 'Wytnij',
  pdfInkLassoPaste: 'Wklej',
  pdfInkLassoDelete: 'Usuń',
  pdfInkLassoCopied: 'Skopiowano',
  pdfInkLassoHasReplies: 'Pismo z odpowiedziami można tylko przenieść lub usunąć w całości',
} as const satisfies Record<keyof typeof zh, string>
