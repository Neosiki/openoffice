import type { zh } from './zh'

export const cs = {
  pdfFlowScanned: 'Tato stránka je naskenovaný obrázek bez textu.',
  pdfFlowUnreadable: 'Text této stránky nelze správně přečíst.',
  pdfFlowDoubtful: 'Text této stránky může být v jiném pořadí.',
  pdfFlowEmpty: 'Tato stránka je prázdná.',
  pdfFlowShowPage: 'Zobrazit původní stránku',
  pdfFlowPicture: 'Obrázek',
  pdfFlowTable: 'Tabulka',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
