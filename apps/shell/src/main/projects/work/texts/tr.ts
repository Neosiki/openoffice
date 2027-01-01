import type { WorkTexts } from './en'

export const tr: WorkTexts = {
  note: {
    started: 'Yazılmaya başlanan belge: {count}',
    made: '{name} oluşturuldu',
    madeAsHwpx: '{name} oluşturuldu. .hwp olarak oluşturulamadığı için .hwpx dosyası oldu.',
    asking: '“{name}” hakkındaki sorular: {count}',
    stopped: 'Durdurulan belge: {count}',
    stoppedCannot: 'Şu anki hâliyle değiştirilemediği için durdurulan belge: {count}',
    allMade: 'Yeni belgelerin tümü hazır: {count}',
    startedChanging: 'Değiştirilmeye başlanan belge: {count}',
    changed: '“{name}” içinde değiştirilen yer: {count}',
    leftAsWritten: '“{name}” içinde kendi düzenlediğiniz ve olduğu gibi bırakılan yer: {count}',
    nothingToChange: '“{name}” içinde değiştirilecek bir şey yoktu.',
    allChanged: 'Belgelerin tümü değiştirildi: {count}',
    allDone: 'Belgelerin tümü hazır: {count}',
    waitsUnsaved:
      '“{name}” içinde kaydedilmemiş değişiklikler var. AI bunları kaydetmenizi bekliyor.',
    waitsHeld: '“{name}” başka bir programda açık. AI kapatılmasını bekliyor.',
    waitsDetached: '“{name}” ayrı bir pencerede açık. AI o pencerenin kapatılmasını bekliyor.',
    waitsAiBusy: '“{name}” sekmesinde AI yanıt veriyor. Bu iş yanıtın bitmesini bekliyor.',
    waitsRecovery:
      '“{name}” içinde kurtarılabilecek içerik var. Belgeyi açıp ne yapılacağına karar verin, ardından AI devam eder.',
    waitsSameDocument: '“{name}” aynı belgedeki başka bir işin bitmesini bekliyor.',
    answerFailed: 'Kapanış yanıtı yazılamadı.',
    reflectOne: '{name} dosyasındaki değişiklikleri yansıt',
    reflectMany: 'Kaynak dosyalardaki değişiklikleri yansıt: {count}',
  },
  shell: {
    closingMessage: 'Bazı belgeler henüz tamamlanmadı.',
    closingDetail:
      'Kalan belge: {count}. Şimdi kapatırsanız çalışma durur. Uygulamayı bir sonraki açışınızda kaldığı yerden devam edebilirsiniz.',
    stopAndClose: 'Durdur ve kapat',
    keepWriting: 'Çalışmaya devam et',
    notifyAsking: '“{name}” hakkında sorular var.',
    notifyStopped: 'Duran belgeler: {names}',
    notifyFinished: 'Yeni belgelerin tümü hazır: {names}',
    notifyDone: 'Belgelerin tümü hazır: {names}',
    moreNames: '{names} ve {count} belge daha',
  },
}
