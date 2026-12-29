import type { zh } from './zh'

export const ru = {
  pdfTapeTool: 'Лента',
  pdfTapeHint: 'Проведите по тексту, чтобы закрыть его',
  pdfTapeShowAll: 'Показать всё',
  pdfTapeCoverAll: 'Закрыть снова',
  pdfTapeRemoveAll: 'Снять всё',
  pdfTapeRemoved: 'Снято лент: {n}',
  pdfTapeStrip: 'Лента {n}',
  pdfTapeCount: 'лента: {n}',
} as const satisfies Record<keyof typeof zh, string>
