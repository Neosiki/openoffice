import type { zh } from './zh'

export const es = {
  pdfMarksTitle: 'Índice y marcadores',
  pdfMarksPages: 'Páginas',
  pdfMarksContents: 'Índice',
  pdfMarksBookmarks: 'Marcadores',
  pdfMarksToggle: 'Marcador en esta página',
  pdfMarksAdd: 'Añadir marcador aquí',
  pdfMarksNone: 'Aún no hay marcadores',
  pdfMarksReading: 'Leyendo marcadores…',
  pdfMarksReadFailed: 'No se pudieron leer los marcadores de este archivo',
  pdfMarksName: 'Nombre',
  pdfMarksMore: 'Más opciones de {title}',
  pdfMarksEdit: 'Editar índice',
  pdfMarksAddHere: 'Añadir esta página al índice',
  pdfMarksPointHere: 'Apuntar a esta página',
  pdfMarksDeeper: 'Bajar un nivel',
  pdfMarksHigher: 'Subir un nivel',
  pdfMarksInsertBelow: 'Insertar debajo',
  pdfMarksMove: 'Mover {title}',
  pdfMarksFixed:
    'Este índice no se puede editar: hay entradas que abren una dirección web o realizan otra acción',
} as const satisfies Record<keyof typeof zh, string>
