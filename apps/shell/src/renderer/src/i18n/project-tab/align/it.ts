import type { en } from './en'

export const it = {
  title: 'Punti da uniformare',
  titleCount: 'Punti da uniformare: {count}',
  lead: 'I contenuti comuni sono cambiati e in questi punti ci sono ancora quelli vecchi. Ogni documento mantiene il proprio modo di scriverli.',
  reading: 'Ricerca dei punti da uniformare…',

  short: 'Come va abbreviato ora, al posto di “{short}”?',
  shortSave: 'Usa',

  tickDocument: 'Tutti i punti sicuri in {name}',
  places: '{count, plural, one {# punto} other {# punti}}',
  picked: '{picked} su {count, plural, one {# punto} other {# punti}}',
  openNote:
    'Questo documento è aperto. Uniformandolo si cancellano la cronologia di annullamento e ciò che stavi scrivendo nel pannello IA.',
  openNoteNoAi:
    'Questo documento è aperto. Uniformandolo si cancella la cronologia di annullamento.',
  tracked:
    'In questo documento le revisioni sono attive o ne sono rimaste alcune. Ciò che l’app modifica non viene registrato come revisione, quindi nulla è selezionato finché non lo selezioni tu.',
  becomes: 'diventa',
  keep: 'Lascia com’è',
  released: 'Deselezionato, perché non si può modificare insieme al punto che hai scelto.',

  near: 'Testo simile',
  nearLead:
    'Potrebbe essere contenuto vecchio, ma non è scritto in un modo che l’app conosce. L’app non lo tocca.',
  nearMore: 'e {count, plural, one {# altro punto} other {altri # punti}}',
  manual: 'Da modificare a mano',
  kept: '{count, plural, one {# punto lasciato com’è} other {# punti lasciati come sono}}',
  keptAgain: 'Mostra di nuovo',
  unread: 'Documenti che non è stato possibile leggere',
  references:
    'Anche {count, plural, one {# documento di riferimento ha} other {# documenti di riferimento hanno}} contenuti vecchi (non modificati).',

  local: 'Ricerca e modifica avvengono su questo PC. Non si consuma utilizzo dell’IA.',
  localNoAi: 'Ricerca e modifica avvengono su questo PC.',
  willKeep:
    '{count, plural, one {# punto sicuro che hai deselezionato resterà com’è e non sarà più contato come vecchio} other {# punti sicuri che hai deselezionato resteranno come sono e non saranno più contati come vecchi}}.',
  later: 'Più tardi',
  align: 'Uniforma {count, plural, one {# punto} other {# punti}}',
  aligning: 'Uniformazione in corso…',

  busy: 'Un’altra uniformazione è ancora in corso. Riprova tra un momento.',
  stale:
    'Nel frattempo i contenuti comuni sono cambiati, quindi i punti sono stati cercati di nuovo. Controllali e premi ancora il pulsante.',
  broken: 'Qualcosa è andato storto durante l’uniformazione. Qui sotto c’è ciò che resta ora.',

  done: 'Uniformati: {done}',
  doneSome: 'Uniformati: {done}, non uniformati: {failed}',
  changed: '{count, plural, one {# punto uniformato} other {# punti uniformati}}',
  notAligned: 'Non uniformato',
  changedSince:
    'Nel frattempo il documento è cambiato, quindi i suoi punti sono stati cercati di nuovo.',
  stuck:
    'Il file è uniformato, ma la scheda aperta mostra ancora il testo vecchio. Chiudila e riapri il documento.',
  left: 'Ancora vecchio: {list}.',
  leftAt: '{where} ({count, plural, one {# punto} other {# punti}})',
  leftMore: '{count, plural, one {# altro punto} other {altri # punti}}',

  lookingAgain: 'Ricerca di ciò che resta…',
  lookFailed: 'Impossibile cercare ciò che resta.',
  closing:
    '{places, plural, one {Uniformato # punto} other {Uniformati # punti}} in {documents, plural, one {# documento} other {# documenti}} tra quelli che prepari.',
  noneLeft: 'Non restano contenuti vecchi nei modi di scrivere che l’app conosce.',
  noneLeftHere:
    'In questo documento non restano contenuti vecchi nei modi di scrivere che l’app conosce.',
  noneLeftOf: '{names}: non restano contenuti vecchi nei modi di scrivere che l’app conosce.',
  notLooked:
    'Le espressioni contate, come “due settimane fa”, e il testo nelle immagini non vengono cercati.',
  remaining: 'Che cosa resta: {list}.',
  remainingOld: '{count, plural, one {# contenuto vecchio} other {# contenuti vecchi}}',
  remainingCheck: '{count, plural, one {# punto} other {# punti}} da decidere',
  remainingNear: '{count, plural, one {# testo simile} other {# testi simili}}',
  remainingManual: '{count, plural, one {# punto} other {# punti}} da modificare a mano',
  remainingKept: '{count, plural, one {# punto lasciato com’è} other {# punti lasciati come sono}}',
  remainingUnread:
    '{count, plural, one {# documento non leggibile} other {# documenti non leggibili}}',

  slideNumber: 'Diapositiva {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Corpo del testo',
  areaTable: 'Tabella',
  areaHeader: 'Intestazione',
  areaFooter: 'Piè di pagina',
  areaFootnote: 'Nota a piè di pagina',
  areaEndnote: 'Nota di chiusura',
  areaTextbox: 'Casella di testo',
  areaComment: 'Commento',
  areaSlide: 'Diapositiva',
  areaNotes: 'Note',
  areaMaster: 'Schema diapositiva',
  areaChart: 'Grafico',
  areaCell: 'Cella',
  areaSheetHeader: 'Intestazione o piè di pagina',
  areaSheetName: 'Nome foglio',
  areaFormula: 'Formula',
  areaField: 'Campo',
  areaTopic: 'Argomento',
  areaTopicNote: 'Nota dell’argomento',
  areaCode: 'Codice',
  areaFileName: 'Nome file',
  areaOther: 'Altro punto',

  whyOtherYearWord:
    'Prima ci sono parole come “l’anno scorso”, quindi potrebbe trattarsi di un altro anno.',
  whyOtherYearNearby: 'Nello stesso paragrafo compare un altro anno.',
  whyTwoDigitYear: 'L’anno ha solo due cifre, quindi potrebbe non essere una data.',
  whyNoWeekday: 'Accanto non c’è il giorno della settimana, quindi potrebbe non essere una data.',
  whyWrongWeekday: 'Il giorno della settimana accanto non corrisponde a quella data.',
  whyUnknownWeekday: 'Il giorno della settimana accanto non si può riscrivere. Controllalo tu.',
  whyDayMonthOrder: 'Non è chiaro quale numero sia il giorno e quale il mese.',
  whyNoMeridiem: 'Non è chiaro se sia mattina o pomeriggio.',
  whyRange: 'È un estremo di un intervallo che potrebbe non essere più coerente.',
  whyBareNumber: 'È un numero senza valuta, quindi potrebbe non essere un importo.',
  whyInexact: 'Il nuovo importo non è esatto in questa unità.',
  whyPartOfWord: 'Potrebbe essere parte di un’altra parola.',
  whyNoShort: 'Il nuovo valore non ha una forma breve, quindi qui va il testo completo.',
  whySameAsOther: 'È uguale al valore attuale di: {names}.',
  whyTwoItems:
    'Qui viene modificato come “{name}”. Lo stesso valore vecchio era usato per “{names}”, quindi puoi sceglierne solo uno.',
  whyRepeatedColumn:
    'In questa colonna si ripete la stessa data, come in un registro o in una tabella dei turni.',
  whyNumberCell: 'Altre celle potrebbero usare questo numero nei calcoli.',
  whyKeptBefore: 'Hai già lasciato questo punto com’è.',

  manualFormula: 'Fa parte di una formula.',
  manualSheetName: 'È il nome di un foglio.',
  manualAutoDate: 'È una data che il programma inserisce da solo.',
  manualField: 'Fa parte di un campo.',
  manualChartData: 'Viene dai dati di un grafico.',
  manualCode: 'È nel codice o in una parte della pagina che non si vede.',
  manualEncoding: 'Il file non è salvato in UTF-8.',
  manualFormat: 'L’app non modifica i file di questo formato.',
  manualFileName: 'È nel nome del file.',
} satisfies Record<keyof typeof en, string>
