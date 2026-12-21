import type { zh } from './zh'

export const ko = {
  pdfInkLassoHint: '펜으로 둘레를 그려 고르세요',
  pdfInkLassoMenu: '고른 필기',
  pdfInkLassoFrame: '고른 것, 끌어서 옮기기',
  pdfInkLassoResize: '크기 바꾸기',
  pdfInkLassoRotate: '돌리기',
  pdfInkLassoCopy: '복사',
  pdfInkLassoCut: '잘라내기',
  pdfInkLassoPaste: '붙여넣기',
  pdfInkLassoDelete: '지우기',
  pdfInkLassoCopied: '복사했습니다',
  pdfInkLassoHasReplies: '답글이 달린 필기는 옮기거나 통째로 지우기만 할 수 있습니다',
} as const satisfies Record<keyof typeof zh, string>
