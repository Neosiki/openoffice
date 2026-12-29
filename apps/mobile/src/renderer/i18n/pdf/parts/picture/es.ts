import type { zh } from './zh'

export const es = {
  pdfPictureTool: 'Imagen',
  pdfPictureCount: 'imágenes: {n}',
  pdfPictureCrop: 'Recortar',
  pdfPictureFailed: 'No se pudo abrir esta imagen.',
} as const satisfies Record<keyof typeof zh, string>
