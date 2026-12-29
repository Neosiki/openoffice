import type { zh } from './zh'

export const vi = {
  pdfPictureTool: 'Ảnh',
  pdfPictureCount: 'ảnh: {n}',
  pdfPictureCrop: 'Cắt',
  pdfPictureFailed: 'Không mở được ảnh này.',
} as const satisfies Record<keyof typeof zh, string>
