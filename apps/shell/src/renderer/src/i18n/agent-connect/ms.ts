import type { zh } from './zh'

export const ms = {
  title: 'Guna GenOffice daripada program AI lain',
  who: 'Di sini, program AI lain menggunakan GenOffice.',
  desc: 'Program AI seperti Claude Desktop, Claude Code dan Codex mencipta, membaca dan mengedit dokumen dengan GenOffice. [Sambung] menambahkan GenOffice ke fail tetapan program itu.',
  empty:
    'Tiada program AI ditemui pada PC ini. Pasang satu, jalankan sekali, kemudian buka semula halaman ini, atau gunakan “Tetapkan sendiri” di bawah.',
  stateConnected: 'Bersambung',
  stateNotConnected: 'Tidak bersambung',
  stateUpdate: 'Bersambung · kemas kini tersedia',
  stateOccupied: 'Program lain menggunakan nama yang sama (ieumoffice)',
  stateManual: 'Aplikasi tidak dapat mengubah fail tetapan ini; tambahkan entri itu sendiri',
  connect: 'Sambung',
  disconnect: 'Putuskan sambungan',
  update: 'Kemas kini',
  replace: 'Ganti',
  copySnippet: 'Salin entri',
  confirmConnect: 'Menambah entri GenOffice ke {path}.',
  confirmConnectSkill: 'Menambah entri GenOffice ke {path} dan memasang skill dalam {skills}.',
  confirmReplace:
    'Nama ini kini menjalankan {command}. Jika diganti, entri ini akan menjalankan GenOffice.',
  confirmDisconnect: 'Membuang entri GenOffice daripada {path}. Skill kekal.',
  doneRestart: 'Bersambung. Tutup {app} sepenuhnya dan buka semula untuk melihat alat GenOffice.',
  doneNewChat:
    'Bersambung. Buka sembang baharu (atau tetingkap baharu) dalam {app} untuk melihat alat GenOffice.',
  doneRemoved: 'GenOffice telah dibuang daripada {app}.',
  failed: 'Tidak dapat diubah: {error}',
  checkTitle: 'Semak sambungan',
  checkDesc:
    'Menjalankan pelayan GenOffice sekali, seperti yang dilakukan program AI, untuk melihat sama ada ia menjawab.',
  checkRun: 'Semak',
  checkRunning: 'Menyemak…',
  checkOk: 'Pelayan GenOffice menjawab · {n} alat',
  checkTimeout: 'Tiada jawapan dalam 30 saat. Jika PC sedang sibuk, cuba lagi sebentar nanti.',
  checkFailed: 'Pelayan tidak dapat dijalankan: {detail}',
  tryTitle: 'Cuba katakan ini dahulu',
  tryDesc: 'Buka sembang baharu dalam program yang bersambung dan katakan:',
  guideLink: 'Lihat panduan bagi setiap program',
  manualToggle: 'Tetapkan sendiri',
  manualDesc:
    'Untuk program yang tiada dalam senarai, atau jika anda mahu memasukkan tetapan sendiri.',
  manualSkillTitle: 'Pasang skill sahaja',
  manualMcpTitle: 'Salin tetapan MCP',
} satisfies Record<keyof typeof zh, string>
