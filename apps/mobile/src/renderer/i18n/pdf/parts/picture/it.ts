import type { zh } from './zh'

export const it = {
  pdfPictureTool: 'Immagine',
  pdfPictureCount: 'immagini: {n}',
  pdfPictureCrop: 'Ritaglia',
  pdfPictureFailed: 'Impossibile aprire questa immagine.',
} as const satisfies Record<keyof typeof zh, string>
