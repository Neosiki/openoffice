import type { zh } from './zh'

export const zhTW = {
  pdfTapeTool: '膠帶',
  pdfTapeHint: '在文字上劃過即可遮住',
  pdfTapeShowAll: '全部顯示',
  pdfTapeCoverAll: '重新遮住',
  pdfTapeRemoveAll: '全部撕下',
  pdfTapeRemoved: '已撕下膠帶：{n} 條',
  pdfTapeStrip: '膠帶 {n}',
  pdfTapeCount: '膠帶 {n} 條',
} as const satisfies Record<keyof typeof zh, string>
