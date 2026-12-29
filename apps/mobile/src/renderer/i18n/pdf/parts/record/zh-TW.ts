import type { zh } from './zh'

export const zhTW = {
  pdfRecordTool: '錄音',
  pdfRecordHint: '寫下的字會一併記下時間',
  pdfRecordPause: '暫停一下',
  pdfRecordFinish: '結束',
  pdfRecordBusy: '錄音筆記正在錄音。請先結束那段錄音再開始。',
  pdfRecordAdded: '錄音已放入文件 · {time}，{size}',
  pdfRecordFailed: '無法把錄音放入文件。它仍在首頁的「未儲存的錄音」中。',
  pdfRecordListen: '聽錄音',
  pdfRecordList: '錄音清單',
  pdfRecordMore: '{name}：更多',
  pdfRecordDeleted: '錄音已刪除。儲存後，聲音也會從檔案中消失。',
} as const satisfies Record<keyof typeof zh, string>
