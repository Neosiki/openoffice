import type { zh } from './zh'

export const cs = {
  pdfPictureTool: 'Obrázek',
  pdfPictureCount: 'obrázky: {n}',
  pdfPictureCrop: 'Oříznout',
  pdfPictureFailed: 'Tento obrázek se nepodařilo otevřít.',
} as const satisfies Record<keyof typeof zh, string>
