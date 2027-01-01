import type { WorkTexts } from './en'

export const ar: WorkTexts = {
  note: {
    started: 'بدأت كتابة المستندات، وعددها: {count}',
    made: 'تم إعداد {name}',
    madeAsHwpx: 'تم إعداد {name}. تعذّر إعداده بصيغة .hwp، لذا فهو بصيغة .hwpx.',
    asking: 'أسئلة عن {name}: {count}',
    stopped: 'المستندات التي توقفت: {count}',
    stoppedCannot: 'مستندات توقفت لأنه لا يمكن تعديلها بحالتها الحالية: {count}',
    allMade: 'اكتملت كل المستندات الجديدة، وعددها: {count}',
    startedChanging: 'بدأ تعديل المستندات، وعددها: {count}',
    changed: 'عدد المواضع المعدّلة في {name}: {count}',
    leftAsWritten: 'المواضع التي عدّلتها بنفسك في {name} وتُركت كما هي: {count}',
    nothingToChange: 'لم يكن في {name} ما يحتاج إلى تعديل.',
    allChanged: 'اكتمل تعديل كل المستندات، وعددها: {count}',
    allDone: 'اكتملت كل المستندات، وعددها: {count}',
    waitsUnsaved: 'في {name} تغييرات غير محفوظة. ينتظر الذكاء الاصطناعي حتى تحفظها.',
    waitsHeld: 'يفتح برنامج آخر {name}. ينتظر الذكاء الاصطناعي حتى يُغلق.',
    waitsDetached: '{name} مفتوح في نافذة مستقلة. ينتظر الذكاء الاصطناعي حتى تُغلق تلك النافذة.',
    waitsAiBusy: 'يجيب الذكاء الاصطناعي الآن في علامة تبويب {name}. ينتظر هذا العمل حتى ينتهي.',
    waitsRecovery:
      'في {name} محتوى يمكن استرداده. افتح المستند وقرّر ما تفعله به، ثم يتابع الذكاء الاصطناعي.',
    waitsSameDocument: 'ينتظر {name} انتهاء عمل آخر على المستند نفسه.',
    answerFailed: 'تعذّرت كتابة الإجابة الختامية.',
    reflectOne: 'إدراج التغييرات من {name}',
    reflectMany: 'إدراج التغييرات من الملفات المصدر: {count}',
  },
  shell: {
    closingMessage: 'بعض المستندات لم تكتمل بعد.',
    closingDetail:
      'المستندات المتبقية: {count}. إذا أغلقت التطبيق الآن فستتوقف، ويمكنك متابعتها عندما تفتحه في المرة القادمة.',
    stopAndClose: 'إيقاف وإغلاق',
    keepWriting: 'مواصلة العمل',
    notifyAsking: 'توجد أسئلة عن {name}.',
    notifyStopped: 'توقف: {names}',
    notifyFinished: 'اكتملت كل المستندات الجديدة: {names}',
    notifyDone: 'اكتملت كل المستندات: {names}',
    moreNames: '{names} و{count} غيرها',
  },
}
