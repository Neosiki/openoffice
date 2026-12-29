import type { zh } from './zh'

export const zhTW = {
  pdfPictureTool: '圖片',
  pdfPictureCount: '圖片 {n} 張',
  pdfPictureCrop: '裁剪',
  pdfPictureFailed: '無法開啟這張圖片。',
} as const satisfies Record<keyof typeof zh, string>
