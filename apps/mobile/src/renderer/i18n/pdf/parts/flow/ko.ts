import type { zh } from './zh'

export const ko = {
  pdfFlowScanned: '이 쪽은 스캔한 그림이라 글이 없습니다.',
  pdfFlowUnreadable: '이 쪽의 글은 제대로 읽을 수 없습니다.',
  pdfFlowDoubtful: '이 쪽은 글의 차례가 원래와 다를 수 있습니다.',
  pdfFlowEmpty: '빈 쪽입니다.',
  pdfFlowShowPage: '이 쪽 그림으로 보기',
  pdfFlowPicture: '그림',
  pdfFlowTable: '표',
  pdfFlowLetter: '가',
} as const satisfies Record<keyof typeof zh, string>
