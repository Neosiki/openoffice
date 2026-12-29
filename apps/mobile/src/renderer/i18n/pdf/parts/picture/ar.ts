import type { zh } from './zh'

export const ar = {
  pdfPictureTool: 'صورة',
  pdfPictureCount: 'الصور: {n}',
  pdfPictureCrop: 'اقتصاص',
  pdfPictureFailed: 'تعذّر فتح هذه الصورة.',
} as const satisfies Record<keyof typeof zh, string>
