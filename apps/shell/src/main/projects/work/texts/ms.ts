import type { WorkTexts } from './en'

export const ms: WorkTexts = {
  note: {
    started: 'Mula menulis {count} dokumen',
    made: '{name} sudah dibuat',
    madeAsHwpx:
      '{name} sudah dibuat. Dokumen ini tidak dapat dibuat sebagai .hwp, jadi ia disimpan sebagai .hwpx.',
    asking: '{count} soalan tentang {name}',
    stopped: '{count} dokumen terhenti',
    stoppedCannot: '{count} dokumen terhenti kerana tidak boleh diubah dalam keadaannya sekarang',
    allMade: 'Semua dokumen baharu sudah dibuat: {count}',
    startedChanging: 'Mula mengubah {count} dokumen',
    changed: '{count} bahagian dalam {name} sudah diubah',
    leftAsWritten:
      '{count} bahagian dalam {name} yang anda sunting sendiri dibiarkan seperti sedia ada',
    nothingToChange: 'Tiada apa-apa yang perlu diubah dalam {name}.',
    allChanged: 'Semua dokumen sudah diubah: {count}',
    allDone: 'Semua dokumen sudah siap: {count}',
    waitsUnsaved:
      '{name} mempunyai perubahan yang belum disimpan. AI menunggu sehingga anda menyimpannya.',
    waitsHeld: 'Program lain sedang membuka {name}. AI menunggu sehingga ia ditutup.',
    waitsDetached:
      '{name} dibuka dalam tetingkap berasingan. AI menunggu sehingga tetingkap itu ditutup.',
    waitsAiBusy: 'AI sedang menjawab dalam tab {name}. Kerja ini menunggu sehingga ia selesai.',
    waitsRecovery:
      'Terdapat kandungan yang boleh dipulihkan dalam {name}. Buka dokumen dan buat pilihan, kemudian AI akan meneruskan.',
    waitsSameDocument: '{name} menunggu kerja lain pada dokumen yang sama selesai.',
    answerFailed: 'Jawapan penutup tidak dapat ditulis.',
    reflectOne: 'Terapkan perubahan daripada {name}',
    reflectMany: 'Terapkan perubahan daripada fail sumber: {count}',
  },
  shell: {
    closingMessage: 'Beberapa dokumen belum siap.',
    closingDetail:
      'Dokumen yang tinggal: {count}. Jika anda menutup sekarang, kerjanya terhenti, dan anda boleh meneruskannya apabila membuka aplikasi semula.',
    stopAndClose: 'Hentikan dan tutup',
    keepWriting: 'Teruskan kerja',
    notifyAsking: 'Ada soalan tentang {name}.',
    notifyStopped: 'Terhenti: {names}',
    notifyFinished: 'Semua dokumen baharu sudah dibuat: {names}',
    notifyDone: 'Semua dokumen sudah siap: {names}',
    moreNames: '{names} dan {count} lagi',
  },
}
