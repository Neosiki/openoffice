import type { zh } from './zh'

export const tr = {
  pdfRecordTool: 'Ses kaydet',
  pdfRecordHint: 'Yazdıklarınızın zamanı da saklanır',
  pdfRecordPause: 'Duraklat',
  pdfRecordFinish: 'Bitir',
  pdfRecordBusy: 'Şu anda bir sesli not kaydediliyor. Önce o kaydı bitirin.',
  pdfRecordAdded: 'Ses kaydı belgeye eklendi · {time}, {size}',
  pdfRecordFailed:
    'Ses kaydı belgeye eklenemedi. Ana ekrandaki “Dosyaya kaydedilmemiş ses kayıtları” bölümünde duruyor.',
  pdfRecordListen: 'Ses kaydını dinle',
  pdfRecordList: 'Ses kayıtları',
  pdfRecordMore: '{name} için diğer seçenekler',
  pdfRecordDeleted: 'Ses kaydı silindi. Kaydettiğinizde ses dosyadan da silinir.',
} as const satisfies Record<keyof typeof zh, string>
