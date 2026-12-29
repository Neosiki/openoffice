import type { en } from './en'

export const zhTW = {
  title: '設定',
  general: '一般',
  folder: '資料夾',
  switches: 'AI 讀取和記錄的內容',
  gone: '此專案已不在清單中。可以在首頁的「專案」中重新加入它的資料夾。',
  list: '專案清單',

  homeOld: '{count} 處舊內容',
  homeToConfirm: '{count} 份文件待確認',
} satisfies Record<keyof typeof en, string>
