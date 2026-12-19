import type { zh } from './zh'

export const tr = {
  appName: 'Video',
  untitled: 'Yeni Video',
  loading: 'Video düzenleyici açılıyor…',
  failEditor: 'Video düzenleyici başlatılamadı.',
  btnRetry: 'Yeniden dene',
  menuOpenProject: 'Video Projesi Aç…',
  menuExport: 'MP4 Olarak Dışa Aktar…',
  exportFailed: 'Dışa aktarılamadı: {error}',
  exporting: 'Dışa aktarılıyor… %{percent}',
  exportDone: '{name} olarak kaydedildi.',
  exportShow: 'Klasörde göster',
  btnCancel: 'İptal',
  btnClose: 'Kapat',
} satisfies Record<keyof typeof zh, string>
