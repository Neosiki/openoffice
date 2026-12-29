import type { zh } from './zh'

export const es = {
  pdfTapeTool: 'Cinta',
  pdfTapeHint: 'Arrastra sobre el texto para taparlo',
  pdfTapeShowAll: 'Mostrar todo',
  pdfTapeCoverAll: 'Volver a tapar',
  pdfTapeRemoveAll: 'Quitar todas',
  pdfTapeRemoved: 'Cintas quitadas: {n}',
  pdfTapeStrip: 'Cinta {n}',
  pdfTapeCount: 'cinta: {n}',
} as const satisfies Record<keyof typeof zh, string>
