import type { zh } from './zh'

export const id = {
  pdfPictureTool: 'Gambar',
  pdfPictureCount: 'gambar: {n}',
  pdfPictureCrop: 'Pangkas',
  pdfPictureFailed: 'Gambar ini tidak dapat dibuka.',
} as const satisfies Record<keyof typeof zh, string>
