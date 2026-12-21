import type { zh } from './zh'

export const es = {
  pdfInkLassoHint: 'Rodea con el lápiz lo que quieras seleccionar',
  pdfInkLassoMenu: 'Escritura seleccionada',
  pdfInkLassoFrame: 'Selección, arrastra para mover',
  pdfInkLassoResize: 'Cambiar tamaño',
  pdfInkLassoRotate: 'Girar',
  pdfInkLassoCopy: 'Copiar',
  pdfInkLassoCut: 'Cortar',
  pdfInkLassoPaste: 'Pegar',
  pdfInkLassoDelete: 'Eliminar',
  pdfInkLassoCopied: 'Copiado',
  pdfInkLassoHasReplies: 'La escritura con respuestas solo se puede mover o eliminar entera',
} as const satisfies Record<keyof typeof zh, string>
