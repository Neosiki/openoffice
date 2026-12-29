import type { zh } from './zh'

export const he = {
  pdfPictureTool: 'תמונה',
  pdfPictureCount: 'תמונות: {n}',
  pdfPictureCrop: 'חיתוך',
  pdfPictureFailed: 'לא ניתן לפתוח את התמונה.',
} as const satisfies Record<keyof typeof zh, string>
