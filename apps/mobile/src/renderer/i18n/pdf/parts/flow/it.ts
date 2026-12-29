import type { zh } from './zh'

export const it = {
  pdfFlowScanned: 'Questa pagina è un’immagine scansionata senza testo.',
  pdfFlowUnreadable: 'Il testo di questa pagina non può essere letto correttamente.',
  pdfFlowDoubtful: 'Il testo di questa pagina potrebbe non essere in ordine.',
  pdfFlowEmpty: 'Questa pagina è vuota.',
  pdfFlowShowPage: 'Mostra la pagina originale',
  pdfFlowPicture: 'Immagine',
  pdfFlowTable: 'Tabella',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
