import type { WorkTexts } from './en'

export const ar: WorkTexts = {
  note: {
    started: 'بدأت كتابة المستندات، وعددها: {count}',
    made: 'تم إعداد {name}',
    madeAsHwpx: 'تم إعداد {name}. تعذّر إعداده بصيغة .hwp، لذا فهو بصيغة .hwpx.',
    asking: 'أسئلة عن {name}: {count}',
    stopped: 'المستندات التي توقفت: {count}',
    allMade: 'اكتملت كل المستندات الجديدة، وعددها: {count}',
    answerFailed: 'تعذّرت كتابة الإجابة الختامية.',
  },
  shell: {
    closingMessage: 'ما زال الذكاء الاصطناعي يكتب المستندات.',
    closingDetail:
      'المستندات المتبقية: {count}. إذا أغلقت التطبيق الآن فستتوقف، ويمكنك متابعتها عندما تفتحه في المرة القادمة.',
    stopAndClose: 'إيقاف وإغلاق',
    keepWriting: 'مواصلة الكتابة',
    notifyAsking: 'توجد أسئلة عن {name}.',
    notifyStopped: 'توقف: {names}',
    notifyFinished: 'اكتملت كل المستندات الجديدة: {names}',
    moreNames: '{names} و{count} غيرها',
  },
}
