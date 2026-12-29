import type { zh } from './zh'

export const zhTW = {
  pdfAloudMenu: '朗讀',
  pdfAloudPrevious: '上一句',
  pdfAloudNext: '下一句',
  pdfAloudPlay: '朗讀',
  pdfAloudPause: '暫停',
  pdfAloudVoice: '語音',
  pdfAloudVoiceNumber: '{language}語音 {n}',
  pdfAloudClose: '關閉朗讀',
  pdfAloudNoText: '沒有可朗讀的文字。',
  pdfAloudNoVoice: '沒有{language}語音，無法朗讀。請在手機設定的文字轉語音中下載{language}語音。',
  pdfAloudNoEngine: '此手機沒有文字轉語音功能。請檢查手機設定中的文字轉語音。',
  pdfAloudRecording: '錄音時無法朗讀。',
  pdfAloudFailed: '朗讀失敗，請再試一次。',
} as const satisfies Record<keyof typeof zh, string>
