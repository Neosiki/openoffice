import type { zh } from './zh'

export const pl = {
  pdfPictureTool: 'Obraz',
  pdfPictureCount: 'obrazy: {n}',
  pdfPictureCrop: 'Przytnij',
  pdfPictureFailed: 'Nie udało się otworzyć tego obrazu.',
} as const satisfies Record<keyof typeof zh, string>
