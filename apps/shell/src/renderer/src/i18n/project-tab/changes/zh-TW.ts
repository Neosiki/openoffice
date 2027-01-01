import type { en } from './en'

export const zhTW = {
  title: '{name} 中已修改的位置',
  titleCount: '{name} 中已修改的位置：{count}',
  lead: '應用程式保留了每次修改之前的副本，關閉文件後也可以還原。按一下「確認完畢」會刪除副本；不按，30 天後也會刪除。',
  reading: '正在讀取已修改的位置…',
  none: '沒有需要確認的修改。',
  changedTo: '已改為',

  revertNote: '共用內容的值保持不變。',
  openNote: '這份文件正開啟著。它會重新開啟，復原記錄和 AI 面板中正在輸入的內容會消失。',
  openNoteNoAi: '這份文件正開啟著。它會重新開啟，復原記錄會消失。',
  revert: '還原',
  ask: '之後編輯的內容也會消失。',
  askNo: '取消',
  reverted: '已還原到修改之前。',
  revertedAt: '已還原：{when}。',
  undo: '取消還原',
  undone: '已取消還原，文件重新採用修改後的內容。',
  stuck: '檔案已修改，但開啟的分頁仍顯示舊文字。請關閉後重新開啟。',

  gone: '找不到檔案，它可能已改名。你可以取出最後一次修改之前的副本。',
  exportCopy: '副本另存為…',
  exportFailed: '無法儲存到那裡。請換一個名稱，且不要選擇已開啟的檔案。',

  notReverted: '未能還原。',
  notUndone: '未能取消還原。',
  whyPassword: '文件設有密碼，因此無法還原。',
  whyNoCopy: '無法讀取或建立副本。',
  whyChangedSince: '文件在此期間被儲存過。請檢視後再試一次。',
  nothing: '已沒有可以還原的內容。',

  confirm: '確認完畢',
} satisfies Record<keyof typeof en, string>
