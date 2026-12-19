import type { zh } from './zh'

export const ja = {
  appName: '動画',
  untitled: '新しい動画',
  loading: '動画エディターを開いています…',
  failEditor: '動画エディターを起動できませんでした。',
  btnRetry: '再試行',
  menuOpenProject: '動画プロジェクトを開く…',
  menuExport: 'MP4 に書き出し…',
  exportFailed: '書き出せませんでした: {error}',
  exporting: '書き出し中… {percent}%',
  exportDone: '{name} として保存しました。',
  exportShow: 'フォルダーで表示',
  btnCancel: 'キャンセル',
  btnClose: '閉じる',
} satisfies Record<keyof typeof zh, string>
