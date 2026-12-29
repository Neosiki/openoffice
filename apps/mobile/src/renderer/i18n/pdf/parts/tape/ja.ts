import type { zh } from './zh'

export const ja = {
  pdfTapeTool: 'テープ',
  pdfTapeHint: '文字の上をなぞると隠れます',
  pdfTapeShowAll: 'すべて表示',
  pdfTapeCoverAll: 'もう一度隠す',
  pdfTapeRemoveAll: 'すべてはがす',
  pdfTapeRemoved: 'テープを{n}本はがしました',
  pdfTapeStrip: 'テープ {n}',
  pdfTapeCount: 'テープ {n} 本',
} as const satisfies Record<keyof typeof zh, string>
