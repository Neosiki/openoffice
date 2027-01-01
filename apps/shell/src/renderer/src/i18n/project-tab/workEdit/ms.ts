import type { en } from './en'

export const ms = {
  toEdit: '{count} dokumen untuk diubah',
  toEditLead:
    'Salinan sebelum diubah disimpan. Selepas itu anda boleh menyemak setiap dokumen dan mengembalikannya.',
  noneToEdit: 'Tiada lagi dokumen untuk diubah.',
  copiedFrom: 'Salinan {name} yang diubah. Format, jadual dan gambarnya kekal sama',
  copyLead:
    'Dokumen yang disalin tidak diubah. Jika bahan kali ini tidak menyebut sesuatu, AI akan bertanya dan tidak membiarkan kandungan lama.',
  way: 'Cara membuatnya',
  wayCopy: 'Ubah salinannya',
  wayNew: 'Tulis baharu',
  cannot: '{count} dokumen tidak diubah',
  cannotLead: 'Betulkan dokumen itu dahulu, kemudian minta sekali lagi.',
  cannotCopy: 'Tidak dapat disalin untuk diubah. {why}',
  moveUp: 'Pindahkan ke dokumen yang anda buat',
  notMoved: 'Dokumen tidak dapat dipindahkan. Cuba lagi.',
  planChanged:
    'Tiada apa-apa dimulakan kerana ada dokumen yang tidak dapat diubah lagi. Lihat sebabnya di bawah, kemudian mulakan semula.',
  planEmpty: 'Ada rancangan tanpa dokumen yang boleh dimulakan.',
  askAlways: 'Sebelum dokumen sedia ada diubah, rancangan sentiasa ditunjukkan.',
  orderEdit: 'Urutan pengubahan',
  orderBoth: 'Urutan penulisan dan pengubahan',
  turnHint: 'Satu dokumen disiapkan dahulu, kemudian beralih ke dokumen seterusnya.',
  oneAtATime: 'Sambungan ini hanya mengerjakan satu dokumen pada satu masa.',

  runsTurn: 'Dokumen diubah satu demi satu.',
  runsTogether: 'Dokumen diubah serentak.',
  runsOne: 'Satu dokumen sedang diubah.',
  runsTurnBoth: 'Dokumen ditulis dan diubah satu demi satu.',
  runsTogetherBoth: 'Dokumen ditulis dan diubah serentak.',
  held: '{count} dokumen sedang menunggu.',
  doneStay: 'Dokumen yang sudah selesai dikekalkan.',

  editing: 'AI sedang mengubah',
  stepThinking: 'Bersedia',
  stepWriting: 'Mengubah dokumen',
  stepBuilding: 'Memasukkan perubahan ke dalam dokumen',
  stopPerson: 'Dihentikan semasa sedang diubah',
  stopClosed: 'Aplikasi ditutup semasa dokumen sedang diubah',
  stopNoDocument: 'AI selesai tanpa mengubah dokumen',

  startUnsaved: 'Ada perubahan yang belum disimpan. Bermula selepas anda menyimpannya',
  startHeld: 'Word atau program lain sedang membukanya. Bermula selepas ditutup',
  startDetached: 'Terbuka dalam tetingkap berasingan. Bermula selepas tetingkap itu ditutup',
  startAiBusy: 'AI sedang menjawab dalam tab dokumen ini. Bermula selepas selesai',
  startRecovery:
    'Ada kandungan yang boleh dipulihkan. Bermula selepas anda membuka dokumen dan memilih',
  startSameDocument: 'Bermula selepas kerja lain pada dokumen ini selesai',
  putUnsaved: 'Perubahan sudah sedia. Dimasukkan selepas anda menyimpan dokumen',
  putHeld: 'Perubahan sudah sedia. Dimasukkan selepas Word atau program lain menutup dokumen',
  putDetached: 'Perubahan sudah sedia. Dimasukkan selepas tetingkap berasingan itu ditutup',
  putAiBusy: 'Perubahan sudah sedia. Dimasukkan selepas AI dalam tab dokumen ini selesai menjawab',
  putRecovery:
    'Perubahan sudah sedia. Dimasukkan selepas anda membuka dokumen dan memilih kandungan yang dipulihkan',
  putSameDocument: 'Perubahan sudah sedia. Dimasukkan selepas kerja lain pada dokumen ini selesai',

  nothingToChange: 'Tiada apa-apa yang perlu diubah',
  leftAsYours: '{count} tempat yang anda ubah sendiri dibiarkan seadanya',
  leftPlaces: '{count} tempat tidak dimasukkan',
  madeCopied: 'Dibuat daripada salinan {name}',

  referenceLead:
    'Penyelarasan tidak akan mengubahnya. AI hanya mengubahnya selepas anda menekan “Mula” dalam sesuatu rancangan.',
  sourceChanged: '{name} berubah selepas itu',
  sourcesChanged: '{count} bahan berubah selepas itu',
  keepAsIs: 'Biarkan seadanya',
  reflect: 'Kemas kini',

  byAi: 'Diubah oleh AI: {summary}',
  revertNote: 'Hanya dokumen ini kembali seperti sebelum diubah. Dokumen lain kekal sama.',
  added: 'ditambah:',
  removed: 'dipadam:',
  emptyRow: 'Baris kosong ditambah',
  left: 'Tidak dimasukkan',
  leftOf: 'Tidak dimasukkan: {summary}',
  leftTitle: 'Tidak dimasukkan ke dalam {name}: {count}',
  leftNow: 'Sekarang:',
  leftWanted: 'Ditulis AI:',
  leftRemove: 'AI mahu memadam teks ini.',
  take: 'Guna tulisan AI',
  takeRemove: 'Padam teks ini',
  copy: 'Salin teks',
  copied: 'Teks sudah disalin.',
  notCopied: 'Teks tidak dapat disalin.',
  leftNote:
    'Anda sendiri mengubah dan menyimpan bahagian ini semasa AI bekerja, jadi ia dibiarkan seadanya. “Selesai menyemak” turut mengosongkan senarai ini.',
  leftByHand: 'Jika tempat untuk sesuatu teks tidak ditemui, salin dan masukkan sendiri.',
  taken: 'Teks diganti dengan tulisan AI.',
  takenRemove: 'Teks sudah dipadam.',
  notTaken: 'Tidak dapat mengubahnya.',
  readsAnew:
    'Teks di situ sudah berubah, jadi tiada apa-apa dimasukkan. Senarai ini menunjukkan teks yang sekarang.',
  nothingToTake: 'Tiada lagi yang boleh dimasukkan di situ.',

  lineStarted: 'Mula mengubah {count} dokumen.',
  lineStartedBoth: 'Mula menulis dan mengubah {count} dokumen.',
  lineAll: 'Semua dokumen sudah diubah ({count}).',
  lineAllBoth: 'Semua dokumen sudah selesai ({count}).',
  lineChanged: '{count} tempat dalam {name} sudah diubah.',
  lineLeft: '{count} tempat dalam {name} yang anda ubah sendiri tidak dimasukkan.',
  lineLeftToo: '{count} tempat yang anda ubah sendiri tidak dimasukkan.',
  lineNothing: 'Tiada apa-apa yang perlu diubah dalam {name}.',
  lineUnsaved:
    '{name} mempunyai perubahan yang belum disimpan. AI menunggu sehingga anda menyimpannya.',
  lineHeld: 'Program lain sedang membuka {name}. AI menunggu sehingga ia ditutup.',
  lineDetached:
    '{name} dibuka dalam tetingkap berasingan. AI menunggu sehingga tetingkap itu ditutup.',
  lineAiBusy: 'AI sedang menjawab dalam tab {name}. Kerja ini menunggu sehingga ia selesai.',
  lineRecovery:
    'Terdapat kandungan yang boleh dipulihkan dalam {name}. Buka dokumen dan buat pilihan, kemudian AI akan meneruskan.',
  lineSameDocument: '{name} menunggu kerja lain pada dokumen yang sama selesai.',

  tabChanging:
    'AI sedang mengubah dokumen ini. Anda boleh terus menulis. Jika ada yang belum disimpan, perubahan hanya dimasukkan selepas anda menyimpan.',
  tabReady: 'Perubahan daripada AI sudah sedia. Dimasukkan selepas anda menyimpan.',
  tabChanged:
    'AI mengubah {count} tempat dan membuka semula dokumen. Sejarah buat asal hilang, tetapi anda boleh mengembalikannya dari sini.',
  tabNoneChanged:
    '{count} tempat yang hendak diubah AI mengandungi tulisan anda sendiri, jadi dibiarkan seadanya. Tiada apa-apa yang diubah.',
  tabCheck: 'Lihat tempat yang diubah',
  tabCheckLeft: 'Lihat tempat ini',
  tabLine: 'Dokumen yang diubah AI',
} satisfies Record<keyof typeof en, string>
