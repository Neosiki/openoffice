import type { zh } from './zh'

export const ko = {
  pdfMarksTitle: '목차와 책갈피',
  pdfMarksPages: '쪽',
  pdfMarksContents: '목차',
  pdfMarksBookmarks: '책갈피',
  pdfMarksToggle: '이 쪽 책갈피',
  pdfMarksAdd: '이 쪽에 책갈피',
  pdfMarksNone: '아직 책갈피가 없습니다',
  pdfMarksReading: '책갈피를 읽는 중…',
  pdfMarksReadFailed: '이 파일의 책갈피를 읽지 못했습니다',
  pdfMarksName: '이름',
  pdfMarksMore: '{title} 더 보기',
  pdfMarksEdit: '목차 고치기',
  pdfMarksAddHere: '지금 쪽을 목차에 넣기',
  pdfMarksPointHere: '이 쪽을 가리키게',
  pdfMarksDeeper: '한 단계 안으로',
  pdfMarksHigher: '한 단계 밖으로',
  pdfMarksInsertBelow: '아래에 넣기',
  pdfMarksMove: '{title} 옮기기',
  pdfMarksFixed: '이 목차에는 인터넷 주소를 열거나 다른 동작을 하는 항목이 있어 고칠 수 없습니다',
} as const satisfies Record<keyof typeof zh, string>
