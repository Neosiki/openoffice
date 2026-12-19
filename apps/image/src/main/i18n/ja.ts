import type { zh } from './zh'

export const ja = {
  untitled: '無題の画像',
  dlgSaveTitle: '画像を保存',
  btnSave: '保存',
  btnDontSave: '保存しない',
  btnCancel: 'キャンセル',
  closeUnsavedMsg: 'この画像の変更を保存しますか？',
  closeUnsavedDetail: '保存しないと変更内容は失われます。',
  flattenMsg: '透明な部分は白になります。JPEG で保存しますか？',
  flattenDetail: '透明のまま残すには PNG か WebP で保存してください。',
  failUnreadable: 'ファイルを読み込めません。',
  failNotPicture: 'PNG、JPEG、WebP、GIF、BMP の画像ではありません。',
} satisfies Record<keyof typeof zh, string>
