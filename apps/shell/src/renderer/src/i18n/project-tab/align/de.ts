import type { en } from './en'

export const de = {
  title: 'Stellen zum Angleichen',
  titleCount: 'Stellen zum Angleichen: {count}',
  lead: 'Die gemeinsamen Inhalte haben sich geändert, und an diesen Stellen steht noch der alte Inhalt. Jedes Dokument behält seine Schreibweise.',
  reading: 'Stellen zum Angleichen werden gesucht…',

  short: 'Wie soll es statt „{short}“ jetzt kurz heißen?',
  shortSave: 'Übernehmen',

  tickDocument: 'Alle sicheren Stellen in {name}',
  places: '{count, plural, one {# Stelle} other {# Stellen}}',
  picked: '{picked} von {count, plural, one {# Stelle} other {# Stellen}}',
  openNote:
    'Dieses Dokument ist geöffnet. Beim Angleichen gehen der Rückgängig-Verlauf und Ihr angefangener Text im KI-Bereich verloren.',
  openNoteNoAi:
    'Dieses Dokument ist geöffnet. Beim Angleichen geht der Rückgängig-Verlauf verloren.',
  tracked:
    'In diesem Dokument werden Änderungen nachverfolgt, oder es enthält noch nachverfolgte Änderungen. Was die App ändert, wird nicht nachverfolgt. Deshalb ist nichts ausgewählt, bis Sie es selbst auswählen.',
  becomes: 'wird zu',
  keep: 'So lassen',
  released: 'Abgewählt, weil es nicht zusammen mit der gewählten Stelle geändert werden kann.',

  near: 'Ähnlicher Text',
  nearLead:
    'Vielleicht alter Inhalt, aber in einer Schreibweise, die die App nicht kennt. Sie lässt ihn unverändert.',
  nearMore: 'und {count, plural, one {# weitere Stelle} other {# weitere Stellen}}',
  manual: 'Selbst zu ändern',
  kept: '{count, plural, one {# Stelle bleibt, wie sie ist} other {# Stellen bleiben, wie sie sind}}',
  keptAgain: 'Wieder anzeigen',
  unread: 'Dokumente, die nicht gelesen werden konnten',
  references:
    'Auch {count, plural, one {# Referenzdokument enthält} other {# Referenzdokumente enthalten}} alte Inhalte (nicht geändert).',

  local: 'Gesucht und geändert wird auf diesem PC. Das verbraucht kein KI-Kontingent.',
  localNoAi: 'Gesucht und geändert wird auf diesem PC.',
  willKeep:
    '{count, plural, one {Die # sichere Stelle, die Sie abgewählt haben, bleibt, wie sie ist, und zählt} other {Die # sicheren Stellen, die Sie abgewählt haben, bleiben, wie sie sind, und zählen}} künftig nicht mehr als alt.',
  later: 'Später',
  align: '{count, plural, one {# Stelle} other {# Stellen}} angleichen',
  aligning: 'Wird angeglichen…',

  busy: 'Ein anderes Angleichen läuft noch. Versuchen Sie es gleich noch einmal.',
  stale:
    'Die gemeinsamen Inhalte haben sich inzwischen geändert, daher wurde neu gesucht. Prüfen Sie die Stellen und klicken Sie noch einmal.',
  broken: 'Beim Angleichen ist etwas schiefgegangen. Unten steht, was jetzt noch übrig ist.',

  done: 'Angeglichen: {done}',
  doneSome: 'Angeglichen: {done}, nicht angeglichen: {failed}',
  changed: '{count, plural, one {# Stelle} other {# Stellen}} angeglichen',
  notAligned: 'Nicht angeglichen',
  changedSince:
    'Das Dokument hat sich inzwischen geändert, daher wurden seine Stellen neu gesucht.',
  stuck:
    'Die Datei ist angeglichen, aber der geöffnete Tab zeigt noch den alten Text. Schließen Sie ihn und öffnen Sie das Dokument erneut.',
  left: 'Noch alt: {list}.',
  leftAt: '{where} ({count, plural, one {# Stelle} other {# Stellen}})',
  leftMore: '{count, plural, one {# weitere Stelle} other {# weitere Stellen}}',

  lookingAgain: 'Es wird gesucht, was noch übrig ist…',
  lookFailed: 'Was noch übrig ist, konnte nicht gesucht werden.',
  closing:
    '{places, plural, one {# Stelle} other {# Stellen}} in {documents, plural, one {# Dokument} other {# Dokumenten}} von Ihnen angeglichen.',
  noneLeft: 'In den Schreibweisen, die die App kennt, ist kein alter Inhalt mehr übrig.',
  noneLeftHere:
    'In diesem Dokument ist in den Schreibweisen, die die App kennt, kein alter Inhalt mehr übrig.',
  noneLeftOf: '{names}: In den Schreibweisen, die die App kennt, ist kein alter Inhalt mehr übrig.',
  notLooked: 'Gezählte Angaben wie „vor zwei Wochen“ und Text in Bildern werden nicht gesucht.',
  remaining: 'Noch übrig: {list}.',
  remainingOld: '{count, plural, one {# alte Stelle} other {# alte Stellen}}',
  remainingCheck: '{count, plural, one {# Stelle} other {# Stellen}} zu entscheiden',
  remainingNear: '{count, plural, one {# ähnlicher Text} other {# ähnliche Texte}}',
  remainingManual: '{count, plural, one {# Stelle} other {# Stellen}} selbst zu ändern',
  remainingKept: '{count, plural, one {# Stelle} other {# Stellen}} unverändert gelassen',
  remainingUnread:
    '{count, plural, one {# nicht lesbares Dokument} other {# nicht lesbare Dokumente}}',

  slideNumber: 'Folie {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Haupttext',
  areaTable: 'Tabelle',
  areaHeader: 'Kopfzeile',
  areaFooter: 'Fußzeile',
  areaFootnote: 'Fußnote',
  areaEndnote: 'Endnote',
  areaTextbox: 'Textfeld',
  areaComment: 'Kommentar',
  areaSlide: 'Folie',
  areaNotes: 'Notizen',
  areaMaster: 'Folienmaster',
  areaChart: 'Diagramm',
  areaCell: 'Zelle',
  areaSheetHeader: 'Kopf- oder Fußzeile',
  areaSheetName: 'Blattname',
  areaFormula: 'Formel',
  areaField: 'Feld',
  areaTopic: 'Thema',
  areaTopicNote: 'Notiz zum Thema',
  areaCode: 'Code',
  areaFileName: 'Dateiname',
  areaOther: 'Andere Stelle',

  whyOtherYearWord:
    'Davor stehen Wörter wie „letztes Jahr“, es kann also um ein anderes Jahr gehen.',
  whyOtherYearNearby: 'Im selben Absatz steht ein anderes Jahr.',
  whyTwoDigitYear: 'Das Jahr hat nur zwei Ziffern, vielleicht ist es kein Datum.',
  whyNoWeekday: 'Daneben steht kein Wochentag, vielleicht ist es kein Datum.',
  whyWrongWeekday: 'Der Wochentag daneben passt nicht zu diesem Datum.',
  whyUnknownWeekday: 'Der Wochentag daneben lässt sich nicht neu schreiben. Prüfen Sie ihn selbst.',
  whyDayMonthOrder: 'Es ist nicht klar, welche Zahl der Tag und welche der Monat ist.',
  whyNoMeridiem: 'Es ist nicht klar, ob vormittags oder nachmittags gemeint ist.',
  whyRange:
    'Es ist eine Seite eines Zeitraums oder Bereichs, der danach vielleicht nicht mehr stimmt.',
  whyBareNumber: 'Es ist eine Zahl ohne Währung, vielleicht ist es kein Betrag.',
  whyInexact: 'Der neue Betrag geht in dieser Einheit nicht glatt auf.',
  whyPartOfWord: 'Es kann Teil eines anderen Wortes sein.',
  whyNoShort: 'Der neue Wert hat keine Kurzform, daher steht hier der volle Text.',
  whySameAsOther: 'Das ist auch der jetzige Wert von: {names}.',
  whyTwoItems:
    'Hier wird es als „{name}“ geändert. Derselbe alte Wert galt auch für „{names}“, Sie können daher nur eines davon wählen.',
  whyRepeatedColumn:
    'In dieser Spalte steht durchgehend dasselbe Datum, wie in einem Kassenbuch oder Dienstplan.',
  whyNumberCell: 'Andere Zellen rechnen vielleicht mit dieser Zahl.',
  whyKeptBefore: 'Diese Stelle haben Sie schon einmal so gelassen.',

  manualFormula: 'Es ist Teil einer Formel.',
  manualSheetName: 'Es ist der Name eines Blatts.',
  manualAutoDate: 'Es ist ein Datum, das das Programm selbst einsetzt.',
  manualField: 'Es ist Teil eines Felds.',
  manualChartData: 'Es kommt aus den Daten eines Diagramms.',
  manualCode: 'Es steht im Code oder in einem Teil der Seite, der nicht angezeigt wird.',
  manualEncoding: 'Die Datei ist nicht als UTF-8 gespeichert.',
  manualFormat: 'Dateien dieses Formats ändert die App nicht.',
  manualFileName: 'Es steht im Dateinamen.',
} satisfies Record<keyof typeof en, string>
