import type { zh } from './zh'

export const ja = {
  pdfOcrOffer: 'スキャンしたページがあります',
  pdfOcrStart: '文字を認識',
  pdfOcrPreparing: '認識するページを探しています…',
  pdfOcrReading: '文字を読み取り中…（{page}/{total} ページ）',
  pdfOcrStop: '停止',
  pdfOcrStopped: '{total} ページ中 {done} ページまで読み取って停止しました',
  pdfOcrResume: '続きを読み取る',
  pdfOcrRetry: '再試行',
  pdfOcrProtected:
    'パスワード付きの文書では、スキャンしたページの文字を認識しません。PDF ツールの「{tool}」でロックを解除したコピーなら認識できます。',
  pdfOcrClose: '通知を閉じる',
  pdfOcrMenu: 'スキャンしたページの文字を認識',
  pdfOcrDone: '文字をすべて読み取りました。検索やコピーができます。',
  pdfOcrDoneFailed: '文字を読み取りましたが、読み取れないページがありました: {pages}',
  pdfOcrNoText: 'スキャンしたページに文字が見つかりませんでした。',
  pdfOcrAllText: '新しく認識するページはありません。',
  pdfOcrNotSaved: '文書は保存しましたが、認識した文字をファイルに入れられませんでした。',
  pdfOcrGettingModel: '文字認識モデルを準備しています（初回のみ）…',
} as const satisfies Record<keyof typeof zh, string>
