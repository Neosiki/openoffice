import type { zh } from './zh'

export const nl = {
  pdfInkLassoHint: 'Omcirkel met de pen wat je wilt selecteren',
  pdfInkLassoMenu: 'Geselecteerd handschrift',
  pdfInkLassoFrame: 'Selectie, sleep om te verplaatsen',
  pdfInkLassoResize: 'Formaat wijzigen',
  pdfInkLassoRotate: 'Draaien',
  pdfInkLassoCopy: 'Kopiëren',
  pdfInkLassoCut: 'Knippen',
  pdfInkLassoPaste: 'Plakken',
  pdfInkLassoDelete: 'Verwijderen',
  pdfInkLassoCopied: 'Gekopieerd',
  pdfInkLassoHasReplies: 'Handschrift met antwoorden kan alleen verplaatst of helemaal verwijderd worden',
} as const satisfies Record<keyof typeof zh, string>
