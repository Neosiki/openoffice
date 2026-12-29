import type { zh } from './zh'

export const ja = {
  pdfFlowScanned: 'このページはスキャン画像で、文字がありません。',
  pdfFlowUnreadable: 'このページの文字は正しく読み取れません。',
  pdfFlowDoubtful: 'このページは文章の順序が元と異なる場合があります。',
  pdfFlowEmpty: '空白のページです。',
  pdfFlowShowPage: 'このページを元のまま表示',
  pdfFlowPicture: '図',
  pdfFlowTable: '表',
  pdfFlowLetter: 'あ',
} as const satisfies Record<keyof typeof zh, string>
