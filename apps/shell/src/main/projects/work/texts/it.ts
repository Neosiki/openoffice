import type { WorkTexts } from './en'

export const it: WorkTexts = {
  note: {
    started: 'Documenti di cui è iniziata la scrittura: {count}',
    made: 'Documento creato: {name}',
    madeAsHwpx:
      'Documento creato: {name}. Non è stato possibile crearlo come .hwp, quindi è in .hwpx.',
    asking: 'Domande su {name}: {count}',
    stopped: 'Documenti interrotti: {count}',
    stoppedCannot: 'Documenti interrotti perché non modificabili nello stato attuale: {count}',
    allMade: 'Tutti i nuovi documenti sono pronti: {count}',
    startedChanging: 'Documenti di cui è iniziata la modifica: {count}',
    changed: 'Punti modificati in {name}: {count}',
    leftAsWritten:
      'Punti di {name} che avevi modificato e che restano come li hai scritti: {count}',
    nothingToChange: 'In {name} non c’era nulla da modificare.',
    allChanged: 'Tutti i documenti sono stati modificati: {count}',
    allDone: 'Tutti i documenti sono pronti: {count}',
    waitsUnsaved: '{name} contiene modifiche non salvate. L’IA attende che tu le salvi.',
    waitsHeld: 'Un altro programma ha aperto {name}. L’IA attende che venga chiuso.',
    waitsDetached:
      '{name} è aperto in una finestra separata. L’IA attende che quella finestra venga chiusa.',
    waitsAiBusy:
      'Un’IA sta rispondendo nella scheda di {name}. Questo lavoro attende che abbia finito.',
    waitsRecovery:
      'In {name} ci sono contenuti da recuperare. Apri il documento e decidi cosa farne, poi l’IA continuerà.',
    waitsSameDocument: '{name} attende la fine di un altro lavoro sullo stesso documento.',
    answerFailed: 'Non è stato possibile scrivere la risposta finale.',
    reflectOne: 'Riportare le modifiche di {name}',
    reflectMany: 'Riportare le modifiche dei file di origine: {count}',
  },
  shell: {
    closingMessage: 'Alcuni documenti non sono ancora finiti.',
    closingDetail:
      'Documenti rimasti: {count}. Se chiudi ora, il lavoro si interrompe e potrai riprenderlo alla prossima apertura dell’app.',
    stopAndClose: 'Interrompi e chiudi',
    keepWriting: 'Continua il lavoro',
    notifyAsking: 'Ci sono domande su {name}.',
    notifyStopped: 'Scrittura interrotta: {names}',
    notifyFinished: 'Tutti i nuovi documenti sono pronti: {names}',
    notifyDone: 'Tutti i documenti sono pronti: {names}',
    moreNames: '{names} e altri {count}',
  },
}
