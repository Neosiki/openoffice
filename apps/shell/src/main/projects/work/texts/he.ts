import type { WorkTexts } from './en'

export const he: WorkTexts = {
  note: {
    started: 'התחילה כתיבת המסמכים: {count}',
    made: 'הוכן {name}',
    madeAsHwpx: 'הוכן {name}. לא ניתן היה ליצור אותו כ-.hwp, ולכן הוא קובץ .hwpx.',
    asking: 'שאלות לגבי {name}: {count}',
    stopped: 'מסמכים שנעצרו: {count}',
    allMade: 'כל המסמכים החדשים מוכנים: {count}',
    answerFailed: 'לא ניתן היה לכתוב את התשובה המסכמת.',
  },
  shell: {
    closingMessage: 'ה-AI עדיין כותב מסמכים.',
    closingDetail:
      'מסמכים שנותרו: {count}. אם תסגרו עכשיו הם ייעצרו, ותוכלו להמשיך אותם בפעם הבאה שתפתחו את האפליקציה.',
    stopAndClose: 'לעצור ולסגור',
    keepWriting: 'להמשיך לכתוב',
    notifyAsking: 'יש שאלות לגבי {name}.',
    notifyStopped: 'נעצרו: {names}',
    notifyFinished: 'כל המסמכים החדשים מוכנים: {names}',
    moreNames: '{names} ועוד {count}',
  },
}
