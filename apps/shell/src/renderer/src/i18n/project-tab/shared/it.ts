import type { en } from './en'

export const it = {
  title: 'Contenuti comuni',
  lead: 'Ciò che più documenti hanno in comune. Modificalo qui e l’app trova i punti da uniformare.',
  pickTwo:
    'Scegli almeno due documenti da tenere coerenti: i contenuti comuni, come una data o un luogo, si potranno uniformare in tutti in una volta.',
  pickDocuments: 'Scegli i documenti',
  suggestions:
    '{count, plural, one {Trovato # valore che si ripete} other {Trovati # valori che si ripetono}} in più documenti.',
  showSuggestions: 'Vedi',
  add: 'Aggiungi contenuto comune',

  written:
    '{documents, plural, one {# documento} other {# documenti}}, {places, plural, one {# punto} other {# punti}}',
  writtenAria: 'Mostra dove compare “{name}”: {written}',
  notWritten: 'In nessun documento',
  counting: 'Conteggio…',
  old: '{count, plural, one {# contenuto vecchio} other {# contenuti vecchi}}',
  showOld: 'Vedi i punti da uniformare',
  check: '{count} da controllare',
  shortForm: 'In breve: {short}',
  edit: 'Modifica',

  nowhere:
    'Nessun documento contiene ancora questo valore. Che cosa c’è scritto adesso nei documenti?',
  nowhereAria: 'Che cosa c’è scritto adesso nei documenti: {name}',
  setWas: 'Trova',
  stillNowhere: 'Nei documenti non c’è nemmeno quel valore.',
  heldBack: 'Non inviato all’IA: il valore è in un documento con parti nascoste ({document}).',
  notSent: 'Non inviato all’IA.',
  sameAs: 'C’è già un elemento con lo stesso valore ({names}).',

  linkOk: 'Da “{label}” in {file}',
  linkChanged: 'Ora {to} in {file}',
  linkDiffers: 'Diverso da “{label}” in {file}',
  linkLost: 'Cella collegata non trovata in {file}.',
  linkEmpty: 'La cella collegata in {file} è vuota.',
  linkNotANumber:
    'Il contenuto della cella collegata in {file} non si può leggere come questo valore.',
  linkMissing: '{file} non è stato trovato.',
  acceptLinked: 'Cambia',
  unlink: 'Scollega',

  kind: 'Tipo',
  kindDate: 'Data',
  kindTime: 'Ora',
  kindAmount: 'Importo',
  kindText: 'Testo',
  name: 'Nome',
  value: 'Valore',
  currency: 'Valuta',
  short: 'Forma breve',
  shortHint: 'Facoltativo. Il nome breve usato nei documenti.',
  sendToAi: 'Invia insieme alle richieste all’IA',
  save: 'Cambia',
  saveNew: 'Aggiungi',
  cancel: 'Annulla',
  remove: 'Togli dall’elenco',
  removeAsk: 'Vuoi toglierlo dall’elenco? I documenti restano come sono.',
  removeYes: 'Togli',
  removeNo: 'Mantieni',

  invalidDate: 'Scegli una data.',
  invalidTime: 'Scegli un’ora.',
  invalidAmount: 'Scrivi un numero intero maggiore di 0, per esempio 1,250,000.',
  invalidText: 'Scrivi una sola riga di massimo 200 caratteri.',
  invalidName: 'Scrivi un nome di massimo 40 caratteri, su una riga.',
  invalidShort: 'Scrivi una forma breve da 2 a 60 caratteri.',
  invalidCurrency: 'Scegli una valuta.',
} satisfies Record<keyof typeof en, string>
