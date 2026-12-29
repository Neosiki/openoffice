import type { zh } from './zh'

export const zhTW = {
  pdfOcrOffer: '有些頁面是掃描件',
  pdfOcrStart: '辨識文字',
  pdfOcrPreparing: '正在尋找需要辨識的頁面…',
  pdfOcrReading: '正在辨識文字…（第 {page}/{total} 頁）',
  pdfOcrStop: '停止',
  pdfOcrStopped: '已辨識 {total} 頁中的 {done} 頁後停止',
  pdfOcrResume: '繼續辨識',
  pdfOcrRetry: '再試一次',
  pdfOcrProtected:
    '受密碼保護的文件不會辨識掃描頁上的文字。用 PDF 工具中的「{tool}」解鎖後的副本可以辨識。',
  pdfOcrClose: '關閉提示',
  pdfOcrMenu: '辨識掃描頁上的文字',
  pdfOcrDone: '文字已全部辨識，現在可以尋找和複製。',
  pdfOcrDoneFailed: '文字已辨識，但有些頁面無法辨識：{pages}',
  pdfOcrNoText: '掃描頁上找不到文字。',
  pdfOcrAllText: '沒有需要辨識的頁面了。',
  pdfOcrNotSaved: '文件已儲存，但辨識出的文字無法寫入檔案。',
  pdfOcrGettingModel: '正在準備文字辨識模型（僅首次需要）…',
} as const satisfies Record<keyof typeof zh, string>
