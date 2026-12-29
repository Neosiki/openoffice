import type { WorkTexts } from './en'

export const ms: WorkTexts = {
  note: {
    started: 'Mula menulis {count} dokumen',
    made: '{name} sudah dibuat',
    madeAsHwpx:
      '{name} sudah dibuat. Dokumen ini tidak dapat dibuat sebagai .hwp, jadi ia disimpan sebagai .hwpx.',
    asking: '{count} soalan tentang {name}',
    stopped: '{count} dokumen terhenti',
    allMade: 'Semua dokumen baharu sudah dibuat: {count}',
    answerFailed: 'Jawapan penutup tidak dapat ditulis.',
  },
  shell: {
    closingMessage: 'AI masih menulis dokumen.',
    closingDetail:
      'Dokumen yang tinggal: {count}. Jika anda menutup sekarang, penulisannya terhenti, dan anda boleh meneruskannya apabila membuka aplikasi semula.',
    stopAndClose: 'Hentikan dan tutup',
    keepWriting: 'Terus menulis',
    notifyAsking: 'Ada soalan tentang {name}.',
    notifyStopped: 'Terhenti: {names}',
    notifyFinished: 'Semua dokumen baharu sudah dibuat: {names}',
    moreNames: '{names} dan {count} lagi',
  },
}
