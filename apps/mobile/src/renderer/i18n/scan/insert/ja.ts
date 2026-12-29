import type { zh } from './zh'

export const ja = {
  scanInsertEntry: 'スキャンして挿入',
  scanInsertTitle: 'スキャンして挿入',
  scanInsertStartHint:
    'スキャンしたページはこの PDF に直接挿入され、閉じると一時スキャンは削除されます。',
  scanInsertPageSizeHint:
    '挿入するページは前のページ（先頭の場合は次のページ）のサイズに合わせます。',
  scanInsertSheetCount: 'スキャンした {n} ページを挿入します。',
  scanInsertSheetCountOne: 'スキャンした 1 ページを挿入します。',
  scanInsertPreparing: 'スキャンしたページを準備しています…',
  scanInsertFailed: 'スキャンしたページを挿入できませんでした。',
  scanInsertNext: '挿入位置を選ぶ',
  scanInsertDiscardConfirm: 'スキャンしたページを破棄しますか？',
} as const satisfies Record<keyof typeof zh, string>
