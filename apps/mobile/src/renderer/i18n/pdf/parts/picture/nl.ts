import type { zh } from './zh'

export const nl = {
  pdfPictureTool: 'Afbeelding',
  pdfPictureCount: 'afbeeldingen: {n}',
  pdfPictureCrop: 'Bijsnijden',
  pdfPictureFailed: 'Deze afbeelding kon niet worden geopend.',
} as const satisfies Record<keyof typeof zh, string>
