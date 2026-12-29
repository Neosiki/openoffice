import type { zh } from './zh'

export const ja = {
  pdfAloudMenu: '読み上げ',
  pdfAloudPrevious: '前の文',
  pdfAloudNext: '次の文',
  pdfAloudPlay: '読む',
  pdfAloudPause: '一時停止',
  pdfAloudVoice: '音声',
  pdfAloudVoiceNumber: '{language}の音声 {n}',
  pdfAloudClose: '読み上げを閉じる',
  pdfAloudNoText: '読み上げる文字がありません。',
  pdfAloudNoVoice:
    '{language}の音声がないため読み上げできません。端末の設定の「テキスト読み上げ」で{language}の音声をダウンロードしてください。',
  pdfAloudNoEngine:
    'この端末には読み上げ機能がありません。端末の設定の「テキスト読み上げ」を確認してください。',
  pdfAloudRecording: '録音中は読み上げできません。',
  pdfAloudFailed: '読み上げできませんでした。もう一度お試しください。',
} as const satisfies Record<keyof typeof zh, string>
