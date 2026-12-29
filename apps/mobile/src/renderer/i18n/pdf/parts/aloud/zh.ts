// Keys of the "aloud" part of the pdf strings: reading aloud.
// zh holds the key set; every key starts with `pdfAloud`.
export const zh = {
  pdfAloudMenu: '朗读',
  pdfAloudPrevious: '上一句',
  pdfAloudNext: '下一句',
  pdfAloudPlay: '朗读',
  pdfAloudPause: '暂停',
  pdfAloudVoice: '语音',
  pdfAloudVoiceNumber: '{language}语音 {n}',
  pdfAloudClose: '关闭朗读',
  pdfAloudNoText: '没有可朗读的文字。',
  pdfAloudNoVoice: '没有{language}语音，无法朗读。请在手机设置的文字转语音中下载{language}语音。',
  pdfAloudNoEngine: '此手机没有文字转语音功能。请检查手机设置中的文字转语音。',
  pdfAloudRecording: '录音时无法朗读。',
  pdfAloudFailed: '朗读失败，请重试。',
} as const
