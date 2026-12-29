import type { zh } from './zh'

export const pt = {
  pdfPictureTool: 'Imagem',
  pdfPictureCount: 'imagens: {n}',
  pdfPictureCrop: 'Cortar',
  pdfPictureFailed: 'Não foi possível abrir esta imagem.',
} as const satisfies Record<keyof typeof zh, string>
