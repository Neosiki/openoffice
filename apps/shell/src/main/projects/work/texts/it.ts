import type { WorkTexts } from './en'

export const it: WorkTexts = {
  note: {
    started: 'Documenti di cui è iniziata la scrittura: {count}',
    made: 'Documento creato: {name}',
    madeAsHwpx:
      'Documento creato: {name}. Non è stato possibile crearlo come .hwp, quindi è in .hwpx.',
    asking: 'Domande su {name}: {count}',
    stopped: 'Documenti interrotti: {count}',
    allMade: 'Tutti i nuovi documenti sono pronti: {count}',
    answerFailed: 'Non è stato possibile scrivere la risposta finale.',
  },
  shell: {
    closingMessage: 'L’IA sta ancora scrivendo documenti.',
    closingDetail:
      'Documenti rimasti: {count}. Se chiudi ora, la scrittura si interrompe e potrai riprenderla alla prossima apertura dell’app.',
    stopAndClose: 'Interrompi e chiudi',
    keepWriting: 'Continua a scrivere',
    notifyAsking: 'Ci sono domande su {name}.',
    notifyStopped: 'Scrittura interrotta: {names}',
    notifyFinished: 'Tutti i nuovi documenti sono pronti: {names}',
    moreNames: '{names} e altri {count}',
  },
}
