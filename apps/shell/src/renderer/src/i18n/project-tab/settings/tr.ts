import type { en } from './en'

export const tr = {
  title: 'Ayarlar',
  general: 'Genel',
  folder: 'Klasör',
  switches: 'AI’ın okudukları ve hatırladıkları',
  gone: 'Bu proje artık listede değil. Klasörünü Ana sayfa’da, Projeler altında yeniden ekleyebilirsiniz.',
  list: 'Proje listesi',

  homeOld: '{count} eski yer',
  homeToConfirm: 'Kontrol edilecek {count} belge',
} satisfies Record<keyof typeof en, string>
