import type { zh } from './zh'

export const zhTW = {
  pdfFlowScanned: '此頁是掃描圖片，沒有文字。',
  pdfFlowUnreadable: '無法正確讀取此頁的文字。',
  pdfFlowDoubtful: '此頁文字的順序可能與原頁不同。',
  pdfFlowEmpty: '此頁為空白。',
  pdfFlowShowPage: '檢視此頁原樣',
  pdfFlowPicture: '圖片',
  pdfFlowTable: '表格',
  pdfFlowLetter: '文',
} as const satisfies Record<keyof typeof zh, string>
