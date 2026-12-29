import type { zh } from './zh'

export const ja = {
  pdfWordsTurn: '文字に変換',
  pdfWordsToText: '文字に',
  pdfWordsCorrect: '間違った文字はここで直せます。',
  pdfWordsNothing: '文字を読み取れませんでした。直接入力できます。',
  pdfWordsBox: 'テキストボックスに変換',
  pdfWordsCopy: 'テキストだけコピー',
  pdfWordsCopied: 'テキストをコピーしました',
  pdfWordsCopyFailed: 'テキストをコピーできませんでした',
  pdfWordsReading: '手書きを読み取っています',
  pdfWordsReadFailed: '手書きを読み取れませんでした。もう一度お試しください。',
  pdfWordsTitle: '手書き認識',
  pdfWordsAbout:
    '手書きを文字に変換したり検索したりするには、認識データ（約20MB）を一度ダウンロードする必要があります。その後はインターネットなしで使えます。',
  pdfWordsStays: '書いた文字はこの端末の中だけで読み取り、外部には送信しません。',
  pdfWordsMlKit:
    'Androidでは、Google ML Kitが端末情報、アプリのバージョン、エラーコードなどの使用指標をGoogleに送信します。',
  pdfWordsWifi: 'Wi‑Fiでのみダウンロード',
  pdfWordsGet: 'ダウンロード',
  pdfWordsGetting: '認識データをダウンロード中',
  pdfWordsGettingOn: 'この画面を閉じてもダウンロードは続きます。',
  pdfWordsReady: '手書き認識データをダウンロードしました',
  pdfWordsOffline:
    'インターネットに接続していません。接続してからもう一度ダウンロードしてください。',
  pdfWordsNoWifi:
    'Wi‑Fiに接続していません。Wi‑Fiに接続するか、上のスイッチをオフにして、もう一度ダウンロードしてください。',
  pdfWordsNoSpace: '空き容量が足りません。空きを作ってからもう一度ダウンロードしてください。',
  pdfWordsNotHere: 'この端末では手書きを読み取れません。',
  pdfWordsFailed:
    '認識データをダウンロードできませんでした。しばらくしてからもう一度お試しください。',
  pdfWordsFind: '手書きも検索',
  pdfWordsFindClose: '手書き検索の提案を閉じる',
  pdfWordsHit: '手書き',
} as const satisfies Record<keyof typeof zh, string>
