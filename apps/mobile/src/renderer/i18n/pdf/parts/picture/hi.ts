import type { zh } from './zh'

export const hi = {
  pdfPictureTool: 'चित्र',
  pdfPictureCount: 'चित्र: {n}',
  pdfPictureCrop: 'काटें',
  pdfPictureFailed: 'यह चित्र नहीं खुल सका।',
} as const satisfies Record<keyof typeof zh, string>
