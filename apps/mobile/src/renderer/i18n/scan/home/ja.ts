import type { zh } from './zh'

export const ja = {
  scanHomeActionDocument: '文書',
  scanHomeActionBook: '書籍',
  scanHomeActionPhotos: '写真から取り込む',
  scanHomeDraftsHeading: '作成中のスキャン',
  scanHomeDraftPages: '{n}ページ',
  scanHomeDraftExported: '書き出し済み',
  scanHomeDraftMenu: '{name} のメニュー',
  scanHomeDraftDelete: '削除',
  scanHomeDraftDeleteConfirm: '「{name}」を完全に削除しますか？元に戻せません。',
  scanHomeDraftDeletedToast: 'スキャンを削除しました。',
  scanHomeMlKitDeclinedHint:
    'Google スキャナーの案内を辞退したため、文書は写真取り込みになり、文字認識はオフになります。',
  scanStorageTitle: '作成中のスキャン',
  scanStorageSummary: '{count}件 · {size}',
  scanStorageDeleteAll: 'すべて削除',
  scanStorageDeleteAllAria: '作成中のスキャンをすべて削除',
  scanStorageDeleteAllTitle: '作成中のスキャンをすべて削除しますか？',
  scanStorageDeleteAllBody:
    '保存されているスキャン {count}件（{size}）を完全に削除します。元に戻せません。',
  scanShortcutDisabledToast: '書類スキャンを使うには、設定で PDF ツールをオンにしてください。',
  scanHomeDraftDeleteBusy: '開いているか撮影中のスキャン束は削除できません。',
  scanStorageDeleteAllPartial: '{size} を解放しました。使用中の {remaining} 件は残しました。',
  scanStorageDeleteAllBusy: '使用中のスキャン束 {remaining} 件は削除できません。',
  scanHomeNewHeading: '新しくスキャン',
  scanHomeActionDocumentDesc: '紙の書類を 1 枚ずつ撮影します',
  scanHomeActionBookDesc: '見開きを 2 ページに分け、曲がりを平らにします',
  scanHomeActionPhotosDesc: '写真ライブラリから複数枚を選びます',
  scanHomeKeepHint: '撮影したページは束としてこの端末に残ります。閉じても後で続けられます。',
  scanHomeDraftPageOne: '1ページ',
  scanRecovered: 'スキャン中にアプリが終了しました。{n}ページを「{name}」に残しました。',
  scanRecoveredInsert:
    'PDF に挿入する前にアプリが終了しました。{n}ページを「{name}」に残しました。',
  scanRecoveredUnread: '{n}ページは読み取れませんでした。',
} as const satisfies Record<keyof typeof zh, string>
