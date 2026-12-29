import type { en } from './en'

export const zhTW = {
  settings: '設定',
  back: '返回文件清單',
  readFailed: '無法讀取此專案。',
  tryAgain: '重試',
  newer: '這些共用內容由較新版本的 GenOffice 寫入，在這裡只能檢視。若要修改，請更新應用程式。',
  unwritable: '無法寫入此資料夾，因此不能變更共用內容和文件清單。',
  failedMissing: '操作未完成：該項目已不存在。',
  failedUnwritable: '無法寫入此資料夾，因此沒有儲存。',
  failedNewer: '共用內容由較新版本的 GenOffice 寫入，因此沒有儲存。',
  failedFull: '共用內容已滿，請先移除不用的項目。',
  failed: '操作未完成。請再試一次。',
} satisfies Record<keyof typeof en, string>
