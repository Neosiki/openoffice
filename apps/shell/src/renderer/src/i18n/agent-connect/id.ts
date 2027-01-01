import type { zh } from './zh'

export const id = {
  title: 'Pakai GenOffice dari program AI lain',
  who: 'Di sini, program AI lain memakai GenOffice.',
  desc: 'Program AI seperti Claude Desktop, Claude Code, dan Codex membuat, membaca, dan mengubah dokumen dengan GenOffice. [Hubungkan] menambahkan GenOffice ke file pengaturan program itu.',
  empty:
    'Tidak ada program AI yang ditemukan di PC ini. Pasang salah satunya, jalankan sekali, lalu buka lagi halaman ini, atau gunakan “Atur sendiri” di bawah.',
  stateConnected: 'Terhubung',
  stateNotConnected: 'Belum terhubung',
  stateUpdate: 'Terhubung · ada pembaruan',
  stateOccupied: 'Program lain memakai nama yang sama (ieumoffice)',
  stateManual: 'Aplikasi tidak bisa mengubah file pengaturan ini; tambahkan entrinya sendiri',
  connect: 'Hubungkan',
  disconnect: 'Putuskan',
  update: 'Perbarui',
  replace: 'Ganti',
  copySnippet: 'Salin entri',
  confirmConnect: 'Menambahkan entri GenOffice ke {path}.',
  confirmConnectSkill: 'Menambahkan entri GenOffice ke {path} dan memasang skill di {skills}.',
  confirmReplace:
    'Nama ini sekarang menjalankan {command}. Jika diganti, entri ini akan menjalankan GenOffice.',
  confirmDisconnect: 'Menghapus entri GenOffice dari {path}. Skill tetap ada.',
  doneRestart: 'Terhubung. Tutup {app} sepenuhnya lalu buka lagi untuk melihat alat GenOffice.',
  doneNewChat:
    'Terhubung. Buka obrolan baru (atau jendela baru) di {app} untuk melihat alat GenOffice.',
  doneRemoved: 'GenOffice sudah dihapus dari {app}.',
  failed: 'Tidak bisa mengubah: {error}',
  checkTitle: 'Periksa koneksi',
  checkDesc:
    'Menjalankan server GenOffice sekali, seperti yang dilakukan program AI, untuk melihat apakah server menjawab.',
  checkRun: 'Periksa',
  checkRunning: 'Memeriksa…',
  checkOk: 'Server GenOffice menjawab · {n} alat',
  checkTimeout: 'Tidak ada jawaban dalam 30 detik. Jika PC sedang sibuk, coba lagi sebentar lagi.',
  checkFailed: 'Server tidak bisa dijalankan: {detail}',
  tryTitle: 'Coba katakan ini dulu',
  tryDesc: 'Buka obrolan baru di program yang terhubung dan katakan:',
  guideLink: 'Lihat panduan tiap program',
  manualToggle: 'Atur sendiri',
  manualDesc:
    'Untuk program yang tidak ada di daftar, atau jika Anda ingin mengisi pengaturan sendiri.',
  manualSkillTitle: 'Pasang skill saja',
  manualMcpTitle: 'Salin pengaturan MCP',
} satisfies Record<keyof typeof zh, string>
