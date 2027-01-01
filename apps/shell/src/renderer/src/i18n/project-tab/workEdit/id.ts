import type { en } from './en'

export const id = {
  toEdit: '{count} dokumen yang akan diubah',
  toEditLead:
    'Salinan sebelum diubah disimpan. Setelah itu Anda dapat memeriksa setiap dokumen dan mengembalikannya.',
  noneToEdit: 'Tidak ada lagi dokumen yang perlu diubah.',
  copiedFrom: 'Salinan {name} yang diubah. Format, tabel, dan gambarnya tetap sama',
  copyLead:
    'Dokumen yang disalin tidak diubah. Jika bahan kali ini tidak menyebut suatu hal, AI bertanya dan tidak membiarkan isi lama.',
  way: 'Cara membuatnya',
  wayCopy: 'Ubah salinannya',
  wayNew: 'Tulis baru',
  cannot: '{count} dokumen tidak diubah',
  cannotLead: 'Bereskan dulu dokumennya, lalu minta lagi.',
  cannotCopy: 'Tidak dapat disalin untuk diubah. {why}',
  moveUp: 'Pindahkan ke dokumen yang Anda buat',
  notMoved: 'Dokumen tidak dapat dipindahkan. Coba lagi.',
  planChanged:
    'Belum ada yang dimulai karena ada dokumen yang tidak dapat diubah lagi. Lihat alasannya di bawah, lalu mulai lagi.',
  planEmpty: 'Ada rencana tanpa dokumen yang dapat dimulai.',
  askAlways: 'Sebelum dokumen yang sudah ada diubah, rencana selalu ditampilkan.',
  orderEdit: 'Urutan pengubahan',
  orderBoth: 'Urutan penulisan dan pengubahan',
  turnHint: 'Satu dokumen diselesaikan dulu, baru lanjut ke dokumen berikutnya.',
  oneAtATime: 'Koneksi ini hanya mengerjakan satu dokumen dalam satu waktu.',

  runsTurn: 'Dokumen diubah satu per satu.',
  runsTogether: 'Dokumen diubah bersamaan.',
  runsOne: 'Satu dokumen sedang diubah.',
  runsTurnBoth: 'Dokumen ditulis dan diubah satu per satu.',
  runsTogetherBoth: 'Dokumen ditulis dan diubah bersamaan.',
  held: '{count} dokumen sedang menunggu.',
  doneStay: 'Dokumen yang sudah selesai tetap ada.',

  editing: 'AI sedang mengubah',
  stepThinking: 'Bersiap',
  stepWriting: 'Mengubah dokumen',
  stepBuilding: 'Memasukkan perubahan ke dokumen',
  stopPerson: 'Dihentikan saat sedang diubah',
  stopClosed: 'Aplikasi tertutup saat dokumen sedang diubah',
  stopNoDocument: 'AI selesai tanpa mengubah dokumen',

  startUnsaved: 'Ada perubahan yang belum disimpan. Dimulai setelah Anda menyimpannya',
  startHeld: 'Word atau program lain sedang membukanya. Dimulai setelah ditutup',
  startDetached: 'Terbuka di jendela tersendiri. Dimulai setelah jendela itu ditutup',
  startAiBusy: 'AI sedang menjawab di tab dokumen ini. Dimulai setelah selesai',
  startRecovery: 'Ada isi yang dapat dipulihkan. Dimulai setelah Anda membuka dokumen dan memilih',
  startSameDocument: 'Dimulai setelah pekerjaan lain pada dokumen ini selesai',
  putUnsaved: 'Perubahan sudah siap. Dimasukkan setelah Anda menyimpan dokumen',
  putHeld: 'Perubahan sudah siap. Dimasukkan setelah Word atau program lain menutup dokumen',
  putDetached: 'Perubahan sudah siap. Dimasukkan setelah jendela tersendiri itu ditutup',
  putAiBusy: 'Perubahan sudah siap. Dimasukkan setelah AI di tab dokumen ini selesai menjawab',
  putRecovery:
    'Perubahan sudah siap. Dimasukkan setelah Anda membuka dokumen dan memilih isi yang dipulihkan',
  putSameDocument:
    'Perubahan sudah siap. Dimasukkan setelah pekerjaan lain pada dokumen ini selesai',

  nothingToChange: 'Tidak ada yang perlu diubah',
  leftAsYours: '{count} tempat yang Anda ubah sendiri dibiarkan apa adanya',
  leftPlaces: '{count} tempat tidak dimasukkan',
  madeCopied: 'Dibuat dari salinan {name}',

  referenceLead:
    'Penyelarasan tidak pernah mengubahnya. AI baru mengubahnya setelah Anda menekan “Mulai” di sebuah rencana.',
  sourceChanged: '{name} berubah setelah itu',
  sourcesChanged: '{count} bahan berubah setelah itu',
  keepAsIs: 'Biarkan apa adanya',
  reflect: 'Perbarui',

  byAi: 'Diubah oleh AI: {summary}',
  revertNote: 'Hanya dokumen ini yang kembali seperti sebelum diubah. Dokumen lain tetap sama.',
  added: 'ditambahkan:',
  removed: 'dihapus:',
  emptyRow: 'Baris kosong ditambahkan',
  left: 'Tidak dimasukkan',
  leftOf: 'Tidak dimasukkan: {summary}',
  leftTitle: 'Tidak dimasukkan ke {name}: {count}',
  leftNow: 'Sekarang:',
  leftWanted: 'Ditulis AI:',
  leftRemove: 'AI ingin menghapus teks ini.',
  take: 'Gunakan tulisan AI',
  takeRemove: 'Hapus teks ini',
  copy: 'Salin teks',
  copied: 'Teks sudah disalin.',
  notCopied: 'Teks tidak dapat disalin.',
  leftNote:
    'Anda sendiri mengubah dan menyimpan bagian ini saat AI bekerja, jadi dibiarkan apa adanya. “Selesai memeriksa” juga mengosongkan daftar ini.',
  leftByHand: 'Jika tempat untuk suatu teks tidak ditemukan, salin dan masukkan sendiri.',
  taken: 'Teks diganti dengan tulisan AI.',
  takenRemove: 'Teks sudah dihapus.',
  notTaken: 'Tidak dapat mengubahnya.',
  readsAnew:
    'Teks di sana sudah berubah, jadi tidak ada yang dimasukkan. Daftar ini menampilkan teks yang sekarang.',
  nothingToTake: 'Tidak ada lagi yang dapat dimasukkan di sana.',

  lineStarted: 'Mulai mengubah {count} dokumen.',
  lineStartedBoth: 'Mulai menulis dan mengubah {count} dokumen.',
  lineAll: 'Semua dokumen sudah diubah ({count}).',
  lineAllBoth: 'Semua dokumen sudah selesai ({count}).',
  lineChanged: '{count} tempat di {name} sudah diubah.',
  lineLeft: '{count} tempat di {name} yang Anda ubah sendiri tidak dimasukkan.',
  lineLeftToo: '{count} tempat yang Anda ubah sendiri tidak dimasukkan.',
  lineNothing: 'Tidak ada yang perlu diubah di {name}.',
  lineUnsaved:
    '{name} memiliki perubahan yang belum disimpan. AI menunggu sampai Anda menyimpannya.',
  lineHeld: 'Program lain sedang membuka {name}. AI menunggu sampai ditutup.',
  lineDetached: '{name} terbuka di jendela terpisah. AI menunggu sampai jendela itu ditutup.',
  lineAiBusy: 'AI sedang menjawab di tab {name}. Pekerjaan ini menunggu sampai selesai.',
  lineRecovery:
    'Ada isi yang bisa dipulihkan di {name}. Buka dokumen dan tentukan pilihan Anda, lalu AI melanjutkan.',
  lineSameDocument: '{name} menunggu pekerjaan lain pada dokumen yang sama selesai.',

  tabChanging:
    'AI sedang mengubah dokumen ini. Anda dapat terus menulis. Jika ada yang belum disimpan, perubahan baru dimasukkan setelah Anda menyimpan.',
  tabReady: 'Perubahan dari AI sudah siap. Dimasukkan setelah Anda menyimpan.',
  tabChanged:
    'AI mengubah {count} tempat dan membuka ulang dokumen. Riwayat urungkan hilang, tetapi Anda dapat mengembalikannya dari sini.',
  tabNoneChanged:
    '{count} tempat yang akan diubah AI berisi tulisan Anda sendiri, jadi dibiarkan apa adanya. Tidak ada yang diubah.',
  tabCheck: 'Lihat tempat yang diubah',
  tabCheckLeft: 'Lihat tempat ini',
  tabLine: 'Dokumen yang diubah AI',
} satisfies Record<keyof typeof en, string>
