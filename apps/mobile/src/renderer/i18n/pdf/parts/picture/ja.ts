import type { zh } from './zh'

export const ja = {
  pdfPictureTool: '写真',
  pdfPictureCount: '写真 {n} 件',
  pdfPictureCrop: '切り抜き',
  pdfPictureFailed: 'この写真を開けませんでした。',
} as const satisfies Record<keyof typeof zh, string>
