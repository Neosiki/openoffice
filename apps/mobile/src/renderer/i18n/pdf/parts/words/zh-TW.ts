import type { zh } from './zh'

export const zhTW = {
  pdfWordsTurn: '轉換為文字',
  pdfWordsToText: '轉文字',
  pdfWordsCorrect: '辨識錯的字可以在這裡改正。',
  pdfWordsNothing: '無法辨識出文字，可以直接輸入。',
  pdfWordsBox: '轉換為文字方塊',
  pdfWordsCopy: '只複製文字',
  pdfWordsCopied: '已複製文字',
  pdfWordsCopyFailed: '無法複製文字',
  pdfWordsReading: '正在辨識手寫內容',
  pdfWordsReadFailed: '無法辨識手寫內容。請再試一次。',
  pdfWordsTitle: '手寫辨識',
  pdfWordsAbout:
    '要把手寫內容轉換為文字或進行搜尋，需要下載一次辨識資料（約 20MB）。下載後不需網路即可使用。',
  pdfWordsStays: '您寫的內容只在這部裝置上辨識，不會傳送到外部。',
  pdfWordsMlKit:
    '在 Android 上，Google ML Kit 會將裝置資訊、應用程式版本、錯誤代碼等使用指標傳送給 Google。',
  pdfWordsWifi: '僅透過 Wi‑Fi 下載',
  pdfWordsGet: '下載',
  pdfWordsGetting: '正在下載辨識資料',
  pdfWordsGettingOn: '關閉這個視窗後仍會繼續下載。',
  pdfWordsReady: '手寫辨識資料已下載',
  pdfWordsOffline: '未連上網路。請連線後重新下載。',
  pdfWordsNoWifi: '未連上 Wi‑Fi。請連上 Wi‑Fi，或關閉上面的開關後重新下載。',
  pdfWordsNoSpace: '儲存空間不足。請騰出空間後重新下載。',
  pdfWordsNotHere: '這部裝置無法辨識手寫內容。',
  pdfWordsFailed: '無法下載辨識資料。請稍後再試。',
  pdfWordsFind: '同時搜尋手寫內容',
  pdfWordsFindClose: '不再建議搜尋手寫內容',
  pdfWordsHit: '手寫',
} as const satisfies Record<keyof typeof zh, string>
