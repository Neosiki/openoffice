import type { zh } from './zh'

export const es = {
  pdfFlowScanned: 'Esta página es una imagen escaneada sin texto.',
  pdfFlowUnreadable: 'El texto de esta página no se puede leer correctamente.',
  pdfFlowDoubtful: 'El texto de esta página puede estar desordenado.',
  pdfFlowEmpty: 'Esta página está vacía.',
  pdfFlowShowPage: 'Ver la página original',
  pdfFlowPicture: 'Imagen',
  pdfFlowTable: 'Tabla',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
