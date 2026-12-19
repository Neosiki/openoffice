import type { zh } from './zh'

export const zhTW = {
  appName: '影片',
  untitled: '新增影片',
  loading: '正在開啟影片編輯器…',
  failEditor: '無法啟動影片編輯器。',
  btnRetry: '重試',
  menuOpenProject: '開啟影片專案…',
  menuExport: '匯出為 MP4…',
  exportFailed: '匯出失敗：{error}',
  exporting: '正在匯出… {percent}%',
  exportDone: '已儲存為 {name}。',
  exportShow: '在資料夾中顯示',
  btnCancel: '取消',
  btnClose: '關閉',
} satisfies Record<keyof typeof zh, string>
