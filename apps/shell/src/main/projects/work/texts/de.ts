import type { WorkTexts } from './en'

export const de: WorkTexts = {
  note: {
    started: 'Dokumente, die jetzt geschrieben werden: {count}',
    made: '{name} wurde erstellt',
    madeAsHwpx:
      '{name} wurde erstellt. Als .hwp war das nicht möglich, daher ist es eine .hwpx-Datei.',
    asking: 'Fragen zu „{name}“: {count}',
    stopped: 'Angehaltene Dokumente: {count}',
    allMade: 'Alle neuen Dokumente sind fertig: {count}',
    answerFailed: 'Die abschließende Antwort konnte nicht geschrieben werden.',
  },
  shell: {
    closingMessage: 'Die KI schreibt noch an Dokumenten.',
    closingDetail:
      'Noch offene Dokumente: {count}. Wenn Sie jetzt schließen, werden sie angehalten. Beim nächsten Öffnen der App können Sie sie fortsetzen.',
    stopAndClose: 'Anhalten und schließen',
    keepWriting: 'Weiterschreiben',
    notifyAsking: 'Es gibt Fragen zu „{name}“.',
    notifyStopped: 'Angehalten: {names}',
    notifyFinished: 'Alle neuen Dokumente sind fertig: {names}',
    moreNames: '{names} und {count} weitere',
  },
}
