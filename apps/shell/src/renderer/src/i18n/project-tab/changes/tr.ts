import type { en } from './en'

export const tr = {
  title: '{name} içinde değişen yerler',
  titleCount: '{name} içinde değişen yerler: {count}',
  lead: 'Uygulama her değişiklikten önceki hâlin bir kopyasını sakladı, bu yüzden belgeyi kapattıktan sonra bile geri alabilirsiniz. “Kontrol bitti” kopyaları siler. 30 gün sonra zaten silinirler.',
  reading: 'Değişen yerler okunuyor…',
  none: 'Kontrol edilecek değişen yer yok.',
  changedTo: 'yeni hâli',

  revertNote: 'Ortak içerikteki değer aynı kalır.',
  openNote:
    'Bu belge açık. Yeniden açılacak; geri alma geçmişi ve AI panelinde yazmakta olduğunuz metin kaybolacak.',
  openNoteNoAi: 'Bu belge açık. Yeniden açılacak ve geri alma geçmişi kaybolacak.',
  revert: 'Eski hâline döndür',
  ask: 'Sonradan düzenlenenler de kaybolur.',
  askNo: 'İptal',
  reverted: 'Belge değişiklikten önceki hâline döndü.',
  revertedAt: 'Eski hâline döndürüldü: {when}.',
  undo: 'Değişikliği geri getir',
  undone: 'Değişiklikler yeniden belgede.',
  stuck: 'Dosya değişti, ancak açık sekme hâlâ eski metni gösteriyor. Kapatıp yeniden açın.',

  gone: 'Dosya bulunamadı. Adı değiştirilmiş olabilir. Son değişiklikten önceki kopyayı kaydedebilirsiniz.',
  exportCopy: 'Kopyayı farklı kaydet…',
  exportFailed: 'Oraya kaydedilemedi. Başka bir ad seçin, açık olan bir dosya olmasın.',

  notReverted: 'Eski hâline döndürülemedi.',
  notUndone: 'Yeniden güncellenemedi.',
  whyPassword: 'Belgenin parolası var, bu yüzden eski hâline döndürülemiyor.',
  whyNoCopy: 'Kopya okunamadı veya oluşturulamadı.',
  whyChangedSince: 'Belge bu arada kaydedildi. Bir bakıp yeniden deneyin.',
  nothing: 'Artık geri alınacak bir şey yok.',

  confirm: 'Kontrol bitti',
} satisfies Record<keyof typeof en, string>
