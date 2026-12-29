import type { zh } from './zh'

export const de = {
  pdfPictureTool: 'Bild',
  pdfPictureCount: 'Bilder: {n}',
  pdfPictureCrop: 'Zuschneiden',
  pdfPictureFailed: 'Dieses Bild konnte nicht geöffnet werden.',
} as const satisfies Record<keyof typeof zh, string>
