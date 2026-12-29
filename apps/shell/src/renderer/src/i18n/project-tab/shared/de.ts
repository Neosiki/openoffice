import type { en } from './en'

export const de = {
  title: 'Gemeinsame Inhalte',
  lead: 'Was mehrere Dokumente gemeinsam haben. Ändern Sie es hier, und die App findet die Stellen zum Angleichen.',
  pickTwo:
    'Wählen Sie mindestens zwei Dokumente, die einheitlich bleiben sollen. Gemeinsame Inhalte wie ein Datum oder ein Ort lassen sich dann in allen auf einmal angleichen.',
  pickDocuments: 'Dokumente wählen',
  suggestions:
    '{count, plural, one {# Wert gefunden, der in mehreren Dokumenten vorkommt} other {# Werte gefunden, die in mehreren Dokumenten vorkommen}}.',
  showSuggestions: 'Anzeigen',
  add: 'Gemeinsamen Inhalt hinzufügen',

  written:
    '{documents, plural, one {# Dokument} other {# Dokumente}}, {places, plural, one {# Stelle} other {# Stellen}}',
  writtenAria: 'Zeigen, wo „{name}“ steht: {written}',
  notWritten: 'In keinem Dokument',
  counting: 'Wird gezählt…',
  old: '{count, plural, one {# alte Stelle} other {# alte Stellen}}',
  showOld: 'Stellen zum Angleichen anzeigen',
  check: '{count} zu prüfen',
  shortForm: 'Kurz: {short}',
  edit: 'Bearbeiten',

  nowhere: 'Dieser Wert steht noch in keinem Dokument. Was steht jetzt in den Dokumenten?',
  nowhereAria: 'Was jetzt in den Dokumenten steht: {name}',
  setWas: 'Suchen',
  stillNowhere: 'Auch dieser Wert steht nicht in den Dokumenten.',
  heldBack:
    'Geht nicht an die KI: Der Wert steht in einem Dokument mit verborgenen Teilen ({document}).',
  notSent: 'Geht nicht an die KI.',
  sameAs: 'Es gibt schon einen Eintrag mit demselben Wert ({names}).',

  linkOk: 'Aus „{label}“ in {file}',
  linkChanged: 'Jetzt {to} in {file}',
  linkDiffers: 'Weicht ab von „{label}“ in {file}',
  linkLost: 'Die verknüpfte Zelle wurde in {file} nicht gefunden.',
  linkEmpty: 'Die verknüpfte Zelle in {file} ist leer.',
  linkNotANumber:
    'Der Inhalt der verknüpften Zelle in {file} lässt sich nicht als dieser Wert lesen.',
  linkMissing: '{file} wurde nicht gefunden.',
  acceptLinked: 'Ändern',
  unlink: 'Verknüpfung lösen',

  kind: 'Art',
  kindDate: 'Datum',
  kindTime: 'Uhrzeit',
  kindAmount: 'Betrag',
  kindText: 'Text',
  name: 'Name',
  value: 'Wert',
  currency: 'Währung',
  short: 'Kurzform',
  shortHint: 'Optional. So heißt es in den Dokumenten kurz.',
  sendToAi: 'Bei Anfragen an die KI mitsenden',
  save: 'Ändern',
  saveNew: 'Hinzufügen',
  cancel: 'Abbrechen',
  remove: 'Aus der Liste entfernen',
  removeAsk: 'Aus der Liste entfernen? Die Dokumente bleiben, wie sie sind.',
  removeYes: 'Entfernen',
  removeNo: 'Behalten',

  invalidDate: 'Wählen Sie ein Datum.',
  invalidTime: 'Wählen Sie eine Uhrzeit.',
  invalidAmount: 'Geben Sie eine ganze Zahl über 0 ein, zum Beispiel 1,250,000.',
  invalidText: 'Geben Sie eine Zeile mit höchstens 200 Zeichen ein.',
  invalidName: 'Geben Sie einen einzeiligen Namen mit höchstens 40 Zeichen ein.',
  invalidShort: 'Geben Sie eine Kurzform mit 2 bis 60 Zeichen ein.',
  invalidCurrency: 'Wählen Sie eine Währung.',
} satisfies Record<keyof typeof en, string>
