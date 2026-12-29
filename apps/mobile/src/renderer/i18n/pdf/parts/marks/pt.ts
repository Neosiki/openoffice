import type { zh } from './zh'

export const pt = {
  pdfMarksTitle: 'Sumário e marcadores',
  pdfMarksPages: 'Páginas',
  pdfMarksContents: 'Sumário',
  pdfMarksBookmarks: 'Marcadores',
  pdfMarksToggle: 'Marcador nesta página',
  pdfMarksAdd: 'Adicionar marcador aqui',
  pdfMarksNone: 'Ainda não há marcadores',
  pdfMarksReading: 'Lendo marcadores…',
  pdfMarksReadFailed: 'Não foi possível ler os marcadores deste arquivo',
  pdfMarksName: 'Nome',
  pdfMarksMore: 'Mais opções de {title}',
  pdfMarksEdit: 'Editar sumário',
  pdfMarksAddHere: 'Adicionar esta página ao sumário',
  pdfMarksPointHere: 'Apontar para esta página',
  pdfMarksDeeper: 'Descer um nível',
  pdfMarksHigher: 'Subir um nível',
  pdfMarksInsertBelow: 'Inserir abaixo',
  pdfMarksMove: 'Mover {title}',
  pdfMarksFixed:
    'Este sumário não pode ser editado: algumas entradas abrem um endereço da web ou executam outra ação',
} as const satisfies Record<keyof typeof zh, string>
