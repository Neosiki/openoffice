import type { zh } from './zh'

export const tr = {
  pdfPictureTool: 'Resim',
  pdfPictureCount: 'resim: {n}',
  pdfPictureCrop: 'Kırp',
  pdfPictureFailed: 'Bu resim açılamadı.',
} as const satisfies Record<keyof typeof zh, string>
