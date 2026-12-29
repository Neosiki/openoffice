import type { WorkTexts } from './en'

export const tr: WorkTexts = {
  note: {
    started: 'Yazılmaya başlanan belge: {count}',
    made: '{name} oluşturuldu',
    madeAsHwpx: '{name} oluşturuldu. .hwp olarak oluşturulamadığı için .hwpx dosyası oldu.',
    asking: '“{name}” hakkındaki sorular: {count}',
    stopped: 'Durdurulan belge: {count}',
    allMade: 'Yeni belgelerin tümü hazır: {count}',
    answerFailed: 'Kapanış yanıtı yazılamadı.',
  },
  shell: {
    closingMessage: 'AI hâlâ belge yazıyor.',
    closingDetail:
      'Kalan belge: {count}. Şimdi kapatırsanız yazma durur. Uygulamayı bir sonraki açışınızda kaldığı yerden devam edebilirsiniz.',
    stopAndClose: 'Durdur ve kapat',
    keepWriting: 'Yazmaya devam et',
    notifyAsking: '“{name}” hakkında sorular var.',
    notifyStopped: 'Duran belgeler: {names}',
    notifyFinished: 'Yeni belgelerin tümü hazır: {names}',
    moreNames: '{names} ve {count} belge daha',
  },
}
