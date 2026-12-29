import type { zh } from './zh'

export const ko = {
  pdfTapeTool: '테이프',
  pdfTapeHint: '글 위를 그으면 가려집니다',
  pdfTapeShowAll: '모두 보이기',
  pdfTapeCoverAll: '다시 가리기',
  pdfTapeRemoveAll: '모두 떼기',
  pdfTapeRemoved: '테이프 {n}개를 뗐습니다',
  pdfTapeStrip: '테이프 {n}',
  pdfTapeCount: '테이프 {n}개',
} as const satisfies Record<keyof typeof zh, string>
