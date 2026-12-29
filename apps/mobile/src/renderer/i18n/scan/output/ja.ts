import type { zh } from './zh'

export const ja = {
  scanPaperLabel: '用紙サイズ',
  scanPaperImageSize: '画像のまま',
  scanQualityLabel: '画質',
  scanQualityOriginal: '元の画質',
  scanQualityBalanced: '標準',
  scanQualityCompact: '小さめ',
  scanRecentNamesLabel: '最近の名前',
  scanCopyAllText: 'すべての文字をコピー',
  scanCopiedTextToast: 'すべてのページの文字をコピーしました。',
  scanAskAi: 'AIに質問',
  scanDeleteAfterExportConfirm: '書き出しが完了しました。このまとまりを削除しますか？',
  scanDeleteAfterExportDelete: '削除',
  scanDeleteAfterExportKeep: '残す',
  scanErrStorageFull: '空き容量が不足しています。まとまりはそのまま残っています。',
  scanErrCopyFailed: '文字をコピーできませんでした。',
  scanMakeFile: 'ファイルを作成',
  scanSizeAbout: '約 {size}',
  scanResultKeep: 'まだ保存していません。保存または共有するとファイルとして残ります。',
  scanOcrModelLoading:
    '文字認識モデルをダウンロードしています。インターネットに接続したまま、少し待ってからもう一度お試しください。',
} as const satisfies Record<keyof typeof zh, string>
