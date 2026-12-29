import type { zh } from './zh'

export const pt = {
  pdfFlowScanned: 'Esta página é uma imagem digitalizada sem texto.',
  pdfFlowUnreadable: 'O texto desta página não pode ser lido corretamente.',
  pdfFlowDoubtful: 'O texto desta página pode estar fora de ordem.',
  pdfFlowEmpty: 'Esta página está vazia.',
  pdfFlowShowPage: 'Ver a página original',
  pdfFlowPicture: 'Imagem',
  pdfFlowTable: 'Tabela',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
