import type { zh } from './zh'

export const nl = {
  pdfFlowScanned: 'Deze pagina is een gescande afbeelding zonder tekst.',
  pdfFlowUnreadable: 'De tekst van deze pagina kan niet goed worden gelezen.',
  pdfFlowDoubtful: 'De tekst van deze pagina staat mogelijk niet in de juiste volgorde.',
  pdfFlowEmpty: 'Deze pagina is leeg.',
  pdfFlowShowPage: 'Originele pagina bekijken',
  pdfFlowPicture: 'Afbeelding',
  pdfFlowTable: 'Tabel',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
