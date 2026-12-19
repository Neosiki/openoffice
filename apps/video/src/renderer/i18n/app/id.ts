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
  speechAskTitle: 'Buat teks film dari ucapan?',
  speechAsk:
    'Model ucapan ({size} MB) perlu diunduh sekali saja. Suara hanya diolah di komputer ini dan tidak pernah dikirim ke mana pun.',
  speechGet: 'Unduh',
  speechGetting: 'Mengunduh model ucapan… {percent}%',
  speechHearing: 'Menuliskan ucapan… {percent}%',
  speechNoModel: 'Model ucapan harus diunduh untuk membuat teks film dari ucapan.',
  speechGetFailed: 'Model ucapan tidak dapat diunduh. Periksa koneksi internet lalu coba lagi.',
  speechFailed: 'Ucapan tidak dapat dituliskan. Coba lagi.',
  speechStopped: 'Penulisan ucapan dihentikan.',
} satisfies Record<keyof typeof zh, string>
