import type { WorkTexts } from './en'

export const id: WorkTexts = {
  note: {
    started: 'Mulai menulis {count} dokumen',
    made: '{name} sudah dibuat',
    madeAsHwpx:
      '{name} sudah dibuat. Dokumen ini tidak dapat dibuat sebagai .hwp, jadi disimpan sebagai .hwpx.',
    asking: '{count} pertanyaan tentang {name}',
    stopped: '{count} dokumen terhenti',
    allMade: 'Semua dokumen baru sudah dibuat: {count}',
    answerFailed: 'Jawaban penutup tidak dapat ditulis.',
  },
  shell: {
    closingMessage: 'AI masih menulis dokumen.',
    closingDetail:
      'Dokumen yang tersisa: {count}. Jika Anda menutup sekarang, penulisannya terhenti, dan Anda dapat melanjutkannya saat membuka aplikasi lagi.',
    stopAndClose: 'Hentikan dan tutup',
    keepWriting: 'Terus menulis',
    notifyAsking: 'Ada pertanyaan tentang {name}.',
    notifyStopped: 'Terhenti: {names}',
    notifyFinished: 'Semua dokumen baru sudah dibuat: {names}',
    moreNames: '{names} dan {count} lainnya',
  },
}
