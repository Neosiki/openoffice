import type { zh } from './zh'

export const pl = {
  pdfFlowScanned: 'Ta strona to zeskanowany obraz bez tekstu.',
  pdfFlowUnreadable: 'Tekstu tej strony nie można poprawnie odczytać.',
  pdfFlowDoubtful: 'Tekst tej strony może być w innej kolejności.',
  pdfFlowEmpty: 'Ta strona jest pusta.',
  pdfFlowShowPage: 'Pokaż stronę w oryginale',
  pdfFlowPicture: 'Obraz',
  pdfFlowTable: 'Tabela',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
