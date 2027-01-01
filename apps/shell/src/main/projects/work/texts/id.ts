import type { WorkTexts } from './en'

export const id: WorkTexts = {
  note: {
    started: 'Mulai menulis {count} dokumen',
    made: '{name} sudah dibuat',
    madeAsHwpx:
      '{name} sudah dibuat. Dokumen ini tidak dapat dibuat sebagai .hwp, jadi disimpan sebagai .hwpx.',
    asking: '{count} pertanyaan tentang {name}',
    stopped: '{count} dokumen terhenti',
    stoppedCannot: '{count} dokumen terhenti karena tidak dapat diubah dalam keadaannya sekarang',
    allMade: 'Semua dokumen baru sudah dibuat: {count}',
    startedChanging: 'Mulai mengubah {count} dokumen',
    changed: '{count} bagian di {name} sudah diubah',
    leftAsWritten: '{count} bagian di {name} yang Anda sunting sendiri dibiarkan apa adanya',
    nothingToChange: 'Tidak ada yang perlu diubah di {name}.',
    allChanged: 'Semua dokumen sudah diubah: {count}',
    allDone: 'Semua dokumen sudah selesai: {count}',
    waitsUnsaved:
      '{name} memiliki perubahan yang belum disimpan. AI menunggu sampai Anda menyimpannya.',
    waitsHeld: 'Program lain sedang membuka {name}. AI menunggu sampai ditutup.',
    waitsDetached: '{name} terbuka di jendela terpisah. AI menunggu sampai jendela itu ditutup.',
    waitsAiBusy: 'AI sedang menjawab di tab {name}. Pekerjaan ini menunggu sampai selesai.',
    waitsRecovery:
      'Ada isi yang bisa dipulihkan di {name}. Buka dokumen dan tentukan pilihan Anda, lalu AI melanjutkan.',
    waitsSameDocument: '{name} menunggu pekerjaan lain pada dokumen yang sama selesai.',
    answerFailed: 'Jawaban penutup tidak dapat ditulis.',
    reflectOne: 'Terapkan perubahan dari {name}',
    reflectMany: 'Terapkan perubahan dari file sumber: {count}',
  },
  shell: {
    closingMessage: 'Beberapa dokumen belum selesai.',
    closingDetail:
      'Dokumen yang tersisa: {count}. Jika Anda menutup sekarang, pekerjaannya terhenti, dan Anda dapat melanjutkannya saat membuka aplikasi lagi.',
    stopAndClose: 'Hentikan dan tutup',
    keepWriting: 'Lanjutkan pekerjaan',
    notifyAsking: 'Ada pertanyaan tentang {name}.',
    notifyStopped: 'Terhenti: {names}',
    notifyFinished: 'Semua dokumen baru sudah dibuat: {names}',
    notifyDone: 'Semua dokumen sudah selesai: {names}',
    moreNames: '{names} dan {count} lainnya',
  },
}
