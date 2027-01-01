import type { WorkTexts } from './en'

export const de: WorkTexts = {
  note: {
    started: 'Dokumente, die jetzt geschrieben werden: {count}',
    made: '{name} wurde erstellt',
    madeAsHwpx:
      '{name} wurde erstellt. Als .hwp war das nicht möglich, daher ist es eine .hwpx-Datei.',
    asking: 'Fragen zu „{name}“: {count}',
    stopped: 'Angehaltene Dokumente: {count}',
    stoppedCannot:
      'Angehalten, weil sie in ihrem jetzigen Zustand nicht geändert werden können: {count}',
    allMade: 'Alle neuen Dokumente sind fertig: {count}',
    startedChanging: 'Dokumente, die jetzt geändert werden: {count}',
    changed: 'Geänderte Stellen in {name}: {count}',
    leftAsWritten: 'Von Ihnen bearbeitete Stellen in {name}, die unverändert bleiben: {count}',
    nothingToChange: 'In {name} musste nichts geändert werden.',
    allChanged: 'Alle Dokumente sind geändert: {count}',
    allDone: 'Alle Dokumente sind fertig: {count}',
    waitsUnsaved: '{name} enthält nicht gespeicherte Änderungen. Die KI wartet, bis Sie speichern.',
    waitsHeld: 'Ein anderes Programm hat {name} geöffnet. Die KI wartet, bis es geschlossen ist.',
    waitsDetached:
      '{name} ist in einem eigenen Fenster geöffnet. Die KI wartet, bis dieses Fenster geschlossen ist.',
    waitsAiBusy:
      'Im Tab von {name} antwortet gerade eine KI. Diese Arbeit wartet, bis sie fertig ist.',
    waitsRecovery:
      'In {name} gibt es Inhalte zum Wiederherstellen. Öffnen Sie das Dokument und entscheiden Sie darüber, dann macht die KI weiter.',
    waitsSameDocument: '{name} wartet, bis eine andere Arbeit am selben Dokument fertig ist.',
    answerFailed: 'Die abschließende Antwort konnte nicht geschrieben werden.',
    reflectOne: 'Änderungen aus {name} übernehmen',
    reflectMany: 'Änderungen aus den Quelldateien übernehmen: {count}',
  },
  shell: {
    closingMessage: 'Einige Dokumente sind noch nicht fertig.',
    closingDetail:
      'Noch offene Dokumente: {count}. Wenn Sie jetzt schließen, werden sie angehalten. Beim nächsten Öffnen der App können Sie sie fortsetzen.',
    stopAndClose: 'Anhalten und schließen',
    keepWriting: 'Weiterarbeiten',
    notifyAsking: 'Es gibt Fragen zu „{name}“.',
    notifyStopped: 'Angehalten: {names}',
    notifyFinished: 'Alle neuen Dokumente sind fertig: {names}',
    notifyDone: 'Alle Dokumente sind fertig: {names}',
    moreNames: '{names} und {count} weitere',
  },
}
