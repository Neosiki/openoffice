import type { zh } from './zh'

export const ko = {
  pdfAloudMenu: '읽어 주기',
  pdfAloudPrevious: '이전 문장',
  pdfAloudNext: '다음 문장',
  pdfAloudPlay: '읽기',
  pdfAloudPause: '멈춤',
  pdfAloudVoice: '음성',
  pdfAloudVoiceNumber: '{language} 음성 {n}',
  pdfAloudClose: '읽어 주기 닫기',
  pdfAloudNoText: '읽을 글이 없습니다.',
  pdfAloudNoVoice:
    '{language} 음성이 없어 읽을 수 없습니다. 휴대폰 설정의 음성 출력에서 {language} 음성을 받으세요.',
  pdfAloudNoEngine:
    '이 휴대폰에는 글을 읽어 주는 음성 기능이 없습니다. 휴대폰 설정의 음성 출력을 확인하세요.',
  pdfAloudRecording: '녹음하는 동안에는 읽어 줄 수 없습니다.',
  pdfAloudFailed: '읽어 주지 못했습니다. 다시 눌러 보세요.',
} as const satisfies Record<keyof typeof zh, string>
