import type { zh } from './zh'

export const vi = {
  pdfTapeTool: 'Băng dính',
  pdfTapeHint: 'Kéo qua chữ để che lại',
  pdfTapeShowAll: 'Hiện tất cả',
  pdfTapeCoverAll: 'Che lại',
  pdfTapeRemoveAll: 'Gỡ tất cả',
  pdfTapeRemoved: 'Đã gỡ {n} băng dính',
  pdfTapeStrip: 'Băng dính {n}',
  pdfTapeCount: 'băng dính: {n}',
} as const satisfies Record<keyof typeof zh, string>
