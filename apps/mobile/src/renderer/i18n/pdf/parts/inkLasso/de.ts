import type { zh } from './zh'

export const de = {
  pdfInkLassoHint: 'Mit dem Stift umkreisen, um auszuwählen',
  pdfInkLassoMenu: 'Ausgewählte Handschrift',
  pdfInkLassoFrame: 'Auswahl, zum Verschieben ziehen',
  pdfInkLassoResize: 'Größe ändern',
  pdfInkLassoRotate: 'Drehen',
  pdfInkLassoCopy: 'Kopieren',
  pdfInkLassoCut: 'Ausschneiden',
  pdfInkLassoPaste: 'Einfügen',
  pdfInkLassoDelete: 'Löschen',
  pdfInkLassoCopied: 'Kopiert',
  pdfInkLassoHasReplies: 'Handschrift mit Antworten kann nur verschoben oder ganz gelöscht werden',
} as const satisfies Record<keyof typeof zh, string>
