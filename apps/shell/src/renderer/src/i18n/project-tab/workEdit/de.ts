import type { en } from './en'

export const de = {
  toEdit: '{count, plural, one {# Dokument wird geändert} other {# Dokumente werden geändert}}',
  toEditLead:
    'Eine Kopie von vorher bleibt erhalten. Danach können Sie jedes Dokument prüfen und die Änderungen zurücknehmen.',
  noneToEdit: 'Es ist kein Dokument zum Ändern übrig.',
  copiedFrom: 'Geänderte Kopie von {name}. Formatierung, Tabellen und Bilder bleiben, wie sie sind',
  copyLead:
    'Das kopierte Dokument bleibt unverändert. Wenn die Unterlagen zu einer alten Stelle nichts sagen, fragt die KI nach, statt sie stehen zu lassen.',
  way: 'Art der Erstellung',
  wayCopy: 'Kopie ändern',
  wayNew: 'Neu schreiben',
  cannot:
    '{count, plural, one {# Dokument wird nicht geändert} other {# Dokumente werden nicht geändert}}',
  cannotLead: 'Bringen Sie das im Dokument in Ordnung und beauftragen Sie es dann noch einmal.',
  cannotCopy: 'Es lässt sich nicht als Kopie ändern. {why}',
  moveUp: 'Zu den Dokumenten, die Sie erstellen',
  notMoved: 'Das Dokument konnte nicht verschoben werden. Versuchen Sie es noch einmal.',
  planChanged:
    'Es wurde nichts gestartet, weil sich ein Dokument nicht mehr ändern lässt. Sehen Sie unten den Grund an und starten Sie dann noch einmal.',
  planEmpty: 'Es gibt einen Plan ohne Dokument, das gestartet werden kann.',
  askAlways: 'Bevor vorhandene Dokumente geändert werden, wird der Plan immer gezeigt.',
  orderEdit: 'Reihenfolge beim Ändern',
  orderBoth: 'Reihenfolge beim Schreiben und Ändern',
  turnHint: 'Das nächste Dokument beginnt, wenn das vorige fertig ist.',
  oneAtATime: 'Diese Verbindung bearbeitet immer nur ein Dokument auf einmal.',

  runsTurn: 'Sie werden nacheinander geändert.',
  runsTogether: 'Sie werden gleichzeitig geändert.',
  runsOne: 'Eins wird gerade geändert.',
  runsTurnBoth: 'Sie werden nacheinander geschrieben und geändert.',
  runsTogetherBoth: 'Sie werden gleichzeitig geschrieben und geändert.',
  held: '{count, plural, one {# Dokument wartet} other {# Dokumente warten}}.',
  doneStay: 'Fertige Dokumente bleiben erhalten.',

  editing: 'KI ändert es',
  stepThinking: 'Wird vorbereitet',
  stepWriting: 'Ändert das Dokument',
  stepBuilding: 'Fügt die Änderungen in das Dokument ein',
  stopPerson: 'Während des Änderns angehalten',
  stopClosed: 'Die App wurde während des Änderns geschlossen',
  stopNoDocument: 'Die KI hat aufgehört, ohne das Dokument zu ändern',

  startUnsaved: 'Es enthält nicht gespeicherte Änderungen. Startet, wenn Sie speichern',
  startHeld:
    'Word oder ein anderes Programm hat es geöffnet. Startet, wenn es dort geschlossen ist',
  startDetached:
    'Es ist in einem eigenen Fenster geöffnet. Startet, wenn Sie dieses Fenster schließen',
  startAiBusy: 'Im Tab des Dokuments antwortet gerade eine KI. Startet, wenn sie fertig ist',
  startRecovery:
    'Es gibt Inhalte zum Wiederherstellen. Startet, wenn Sie das Dokument öffnen und entscheiden',
  startSameDocument: 'Startet, wenn eine andere Arbeit an diesem Dokument fertig ist',
  putUnsaved: 'Die Änderungen sind fertig. Sie werden eingefügt, wenn Sie speichern',
  putHeld:
    'Die Änderungen sind fertig. Sie werden eingefügt, wenn Word oder ein anderes Programm das Dokument schließt',
  putDetached:
    'Die Änderungen sind fertig. Sie werden eingefügt, wenn Sie das eigene Fenster schließen',
  putAiBusy:
    'Die Änderungen sind fertig. Sie werden eingefügt, wenn die KI im Tab des Dokuments fertig geantwortet hat',
  putRecovery:
    'Die Änderungen sind fertig. Sie werden eingefügt, wenn Sie das Dokument öffnen und über die Wiederherstellung entscheiden',
  putSameDocument:
    'Die Änderungen sind fertig. Sie werden eingefügt, wenn eine andere Arbeit an diesem Dokument fertig ist',

  nothingToChange: 'Es musste nichts geändert werden',
  leftAsYours:
    '{count, plural, one {# von Ihnen bearbeitete Stelle blieb unverändert} other {# von Ihnen bearbeitete Stellen blieben unverändert}}',
  leftPlaces: '{count, plural, one {# Stelle nicht eingefügt} other {# Stellen nicht eingefügt}}',
  madeCopied: 'Erstellt aus einer Kopie von {name}',

  referenceLead:
    'Beim Angleichen werden sie nie geändert. Die KI ändert sie erst, wenn Sie in einem Plan auf [Starten] klicken.',
  sourceChanged: '{name} hat sich seitdem geändert',
  sourcesChanged:
    '{count, plural, one {# Quelle hat} other {# Quellen haben}} sich seitdem geändert',
  keepAsIs: 'So lassen',
  reflect: 'Aktualisieren',

  byAi: 'Von der KI geändert: {summary}',
  revertNote:
    'Nur dieses Dokument wird wieder, wie es vorher war. Die anderen bleiben, wie sie sind.',
  added: 'hinzugefügt:',
  removed: 'entfernt:',
  emptyRow: 'Leere Zeile hinzugefügt',
  left: 'Nicht eingefügt',
  leftOf: 'Nicht eingefügt: {summary}',
  leftTitle: 'Nicht eingefügt in {name}: {count}',
  leftNow: 'Jetzt:',
  leftWanted: 'Von der KI:',
  leftRemove: 'Die KI wollte diesen Text löschen.',
  take: 'Text der KI übernehmen',
  takeRemove: 'Diesen Text löschen',
  copy: 'Text kopieren',
  copied: 'Der Text wurde kopiert.',
  notCopied: 'Der Text konnte nicht kopiert werden.',
  leftNote:
    'Diese Stellen haben Sie in der Zwischenzeit selbst bearbeitet und gespeichert, deshalb bleiben sie so. „Prüfung abgeschlossen“ leert auch diese Liste.',
  leftByHand:
    'Findet die App für einen Text keine Stelle, kopieren Sie ihn und fügen Sie ihn selbst ein.',
  taken: 'Der Text der KI steht jetzt im Dokument.',
  takenRemove: 'Der Text wurde gelöscht.',
  notTaken: 'Das Ändern ging nicht.',
  readsAnew:
    'Der Text dort hat sich inzwischen geändert, deshalb wurde nichts eingefügt. Die Liste zeigt, wie er jetzt lautet.',
  nothingToTake: 'Dort gibt es nichts mehr einzufügen.',

  lineStarted: '{count, plural, one {# Dokument wird} other {# Dokumente werden}} jetzt geändert.',
  lineStartedBoth:
    '{count, plural, one {# Dokument wird} other {# Dokumente werden}} jetzt geschrieben und geändert.',
  lineAll:
    '{count, plural, one {Das Dokument ist geändert.} other {Alle # Dokumente sind geändert.}}',
  lineAllBoth:
    '{count, plural, one {Das Dokument ist fertig.} other {Alle # Dokumente sind fertig.}}',
  lineChanged: 'In {name} {count, plural, one {wurde # Stelle} other {wurden # Stellen}} geändert.',
  lineLeft:
    'In {name}: {count, plural, one {# Stelle, die Sie selbst bearbeitet haben, blieb} other {# Stellen, die Sie selbst bearbeitet haben, blieben}} unverändert.',
  lineLeftToo:
    '{count, plural, one {# Stelle, die Sie selbst bearbeitet haben, blieb} other {# Stellen, die Sie selbst bearbeitet haben, blieben}} unverändert.',
  lineNothing: 'In {name} musste nichts geändert werden.',
  lineUnsaved: '{name} enthält nicht gespeicherte Änderungen. Die KI wartet, bis Sie speichern.',
  lineHeld: 'Ein anderes Programm hat {name} geöffnet. Die KI wartet, bis es geschlossen ist.',
  lineDetached:
    '{name} ist in einem eigenen Fenster geöffnet. Die KI wartet, bis dieses Fenster geschlossen ist.',
  lineAiBusy:
    'Im Tab von {name} antwortet gerade eine KI. Diese Arbeit wartet, bis sie fertig ist.',
  lineRecovery:
    'In {name} gibt es Inhalte zum Wiederherstellen. Öffnen Sie das Dokument und entscheiden Sie darüber, dann macht die KI weiter.',
  lineSameDocument: '{name} wartet, bis eine andere Arbeit am selben Dokument fertig ist.',

  tabChanging:
    'Die KI ändert dieses Dokument. Sie können weiterschreiben. Ist etwas nicht gespeichert, werden die Änderungen erst nach dem Speichern eingefügt.',
  tabReady: 'Die Änderungen der KI sind fertig. Sie werden eingefügt, wenn Sie speichern.',
  tabChanged:
    'Die KI hat {count, plural, one {# Stelle} other {# Stellen}} geändert und das Dokument neu geöffnet. Der Rückgängig-Verlauf ist weg, aber hier können Sie die Änderungen zurücknehmen.',
  tabNoneChanged:
    '{count, plural, one {# Stelle blieb} other {# Stellen blieben}} so, wie Sie sie selbst geschrieben haben. Sonst wurde nichts geändert.',
  tabCheck: 'Geänderte Stellen ansehen',
  tabCheckLeft: 'Diese Stellen ansehen',
  tabLine: 'Dokument, das die KI ändert',
} satisfies Record<keyof typeof en, string>
