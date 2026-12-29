import type { zh } from './zh'

export const en = {
  pdfPictureTool: 'Picture',
  pdfPictureCount: 'pictures: {n}',
  pdfPictureCrop: 'Crop',
  pdfPictureFailed: 'This picture could not be opened.',
} as const satisfies Record<keyof typeof zh, string>
