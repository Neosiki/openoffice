import type { zh } from './zh'

export const fr = {
  pdfPictureTool: 'Image',
  pdfPictureCount: 'images : {n}',
  pdfPictureCrop: 'Recadrer',
  pdfPictureFailed: 'Impossible d’ouvrir cette image.',
} as const satisfies Record<keyof typeof zh, string>
