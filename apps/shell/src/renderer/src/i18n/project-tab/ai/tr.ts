import type { en } from './en'

export const tr = {
  title: 'Proje sohbeti',
  open: 'Proje sohbetini aç',
  collapse: 'Proje sohbetini daralt',
  folderGone:
    'Proje klasörü bulunamadığı için hiçbir şey gönderilmedi. Taşıdıysanız yeni konumunu Ayarlar’da seçin.',
} satisfies Record<keyof typeof en, string>
