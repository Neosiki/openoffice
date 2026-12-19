import type { zh } from './zh'

export const id = {
  appName: 'Video',
  untitled: 'Video Baru',
  loading: 'Membuka editor video…',
  failEditor: 'Editor video tidak dapat dimulai.',
  btnRetry: 'Coba lagi',
  menuOpenProject: 'Buka Proyek Video…',
  menuExport: 'Ekspor ke MP4…',
  exportFailed: 'Ekspor gagal: {error}',
  exporting: 'Mengekspor… {percent}%',
  exportDone: 'Disimpan sebagai {name}.',
  exportShow: 'Tampilkan di folder',
  btnCancel: 'Batal',
  btnClose: 'Tutup',
} satisfies Record<keyof typeof zh, string>
