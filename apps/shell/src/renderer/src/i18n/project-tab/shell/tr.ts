import type { en } from './en'

export const tr = {
  settings: 'Ayarlar',
  back: 'Belgelere dön',
  readFailed: 'Bu proje okunamadı.',
  tryAgain: 'Yeniden dene',
  newer:
    'Ortak içerik, GenOffice uygulamasının daha yeni bir sürümüyle yazılmış. Burada yalnızca bakabilirsiniz. Değiştirmek için uygulamayı güncelleyin.',
  unwritable: 'Bu klasöre yazılamıyor, bu yüzden ortak içerik ve belge listeleri değiştirilemiyor.',
  failedMissing: 'Yapılamadı: o öğe artık yok.',
  failedUnwritable: 'Kaydedilmedi: bu klasöre yazılamıyor.',
  failedNewer:
    'Kaydedilmedi: ortak içerik, GenOffice uygulamasının daha yeni bir sürümüyle yazılmış.',
  failedFull: 'Ortak içerik için yer kalmadı. Önce bir şeyler kaldırın.',
  failed: 'Bu işlem olmadı. Yeniden deneyin.',
} satisfies Record<keyof typeof en, string>
