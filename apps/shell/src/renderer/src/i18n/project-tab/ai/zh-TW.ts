import type { en } from './en'

export const zhTW = {
  title: '專案對話',
  open: '展開專案對話',
  collapse: '收合專案對話',
  folderGone: '找不到專案的資料夾，因此沒有送出。如果你移動了它，請在「設定」中選擇新位置。',
} satisfies Record<keyof typeof en, string>
