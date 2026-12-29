import type { zh } from './zh'

export const tr = {
  pdfFlowScanned: 'Bu sayfa, metin içermeyen taranmış bir görüntü.',
  pdfFlowUnreadable: 'Bu sayfanın metni doğru okunamıyor.',
  pdfFlowDoubtful: 'Bu sayfadaki metnin sırası farklı olabilir.',
  pdfFlowEmpty: 'Bu sayfa boş.',
  pdfFlowShowPage: 'Sayfayı aslı gibi göster',
  pdfFlowPicture: 'Resim',
  pdfFlowTable: 'Tablo',
  pdfFlowLetter: 'A',
} as const satisfies Record<keyof typeof zh, string>
