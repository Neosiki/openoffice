import type { zh } from './zh'

export const zhTW = {
  pdfMarksTitle: '目錄與書籤',
  pdfMarksPages: '頁面',
  pdfMarksContents: '目錄',
  pdfMarksBookmarks: '書籤',
  pdfMarksToggle: '為此頁加書籤',
  pdfMarksAdd: '在此頁加入書籤',
  pdfMarksNone: '尚無書籤',
  pdfMarksReading: '正在讀取書籤…',
  pdfMarksReadFailed: '無法讀取此檔案的書籤',
  pdfMarksName: '名稱',
  pdfMarksMore: '{title} 的更多操作',
  pdfMarksEdit: '編輯目錄',
  pdfMarksAddHere: '將目前頁加入目錄',
  pdfMarksPointHere: '指向目前頁',
  pdfMarksDeeper: '降低一級',
  pdfMarksHigher: '提升一級',
  pdfMarksInsertBelow: '在下方插入',
  pdfMarksMove: '移動 {title}',
  pdfMarksFixed: '此目錄無法編輯：有的項目會開啟網址或執行其他動作',
} as const satisfies Record<keyof typeof zh, string>
