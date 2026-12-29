import type { zh } from './zh'

export const ko = {
  pdfPictureTool: '사진',
  pdfPictureCount: '사진 {n}개',
  pdfPictureCrop: '자르기',
  pdfPictureFailed: '사진을 열지 못했습니다.',
} as const satisfies Record<keyof typeof zh, string>
