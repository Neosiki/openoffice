import type { zh } from './zh'

export const fr = {
  pdfFlowScanned: 'Cette page est une image numérisée, sans texte.',
  pdfFlowUnreadable: 'Le texte de cette page ne peut pas être lu correctement.',
  pdfFlowDoubtful: 'Le texte de cette page peut être dans le désordre.',
  pdfFlowEmpty: 'Cette page est vide.',
  pdfFlowShowPage: 'Voir la page telle quelle',
  pdfFlowPicture: 'Image',
  pdfFlowTable: 'Tableau',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
