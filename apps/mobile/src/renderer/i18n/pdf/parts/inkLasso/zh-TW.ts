import type { zh } from './zh'

export const zhTW = {
  pdfInkLassoHint: '用筆圈出要選取的內容',
  pdfInkLassoMenu: '所選筆跡',
  pdfInkLassoFrame: '所選內容，拖曳以移動',
  pdfInkLassoResize: '調整大小',
  pdfInkLassoRotate: '旋轉',
  pdfInkLassoCopy: '複製',
  pdfInkLassoCut: '剪下',
  pdfInkLassoPaste: '貼上',
  pdfInkLassoDelete: '刪除',
  pdfInkLassoCopied: '已複製',
  pdfInkLassoHasReplies: '有回覆的筆跡只能移動或整體刪除',
} as const satisfies Record<keyof typeof zh, string>
