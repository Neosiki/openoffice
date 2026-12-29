import type { zh } from './zh'

export const ko = {
  pdfRecordTool: '녹음',
  pdfRecordHint: '쓴 글씨에 시각이 함께 남습니다',
  pdfRecordPause: '잠깐 멈춤',
  pdfRecordFinish: '마치기',
  pdfRecordBusy: '녹음 노트를 녹음하고 있습니다. 그 녹음을 마친 뒤 시작하세요.',
  pdfRecordAdded: '녹음을 문서에 넣었습니다 · {time}, {size}',
  pdfRecordFailed: '녹음을 문서에 넣지 못했습니다. 홈의 “저장하지 않은 녹음”에 남아 있습니다.',
  pdfRecordListen: '녹음 듣기',
  pdfRecordList: '녹음 목록',
  pdfRecordMore: '{name} 더보기',
  pdfRecordDeleted: '녹음을 지웠습니다. 저장하면 파일에서도 소리가 사라집니다.',
} as const satisfies Record<keyof typeof zh, string>
