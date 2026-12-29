import type { zh } from './zh'

export const ru = {
  pdfPictureTool: 'Изображение',
  pdfPictureCount: 'изображения: {n}',
  pdfPictureCrop: 'Обрезать',
  pdfPictureFailed: 'Не удалось открыть это изображение.',
} as const satisfies Record<keyof typeof zh, string>
