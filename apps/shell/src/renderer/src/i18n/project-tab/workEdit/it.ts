import type { en } from './en'

export const it = {
  toEdit: '{count, plural, one {# documento da modificare} other {# documenti da modificare}}',
  toEditLead:
    'Viene conservata una copia di prima. Poi puoi controllare ogni documento e tornare indietro.',
  noneToEdit: 'Non resta nessun documento da modificare.',
  copiedFrom: 'Copia modificata di {name}. Formattazione, tabelle e immagini restano come sono',
  copyLead:
    'Il documento copiato non viene modificato. Se il materiale non dice nulla su un vecchio passaggio, l’IA chiede invece di lasciarlo.',
  way: 'Come crearlo',
  wayCopy: 'Modifica una copia',
  wayNew: 'Scrivi da zero',
  cannot: '{count, plural, one {# documento non modificato} other {# documenti non modificati}}',
  cannotLead: 'Sistema il documento, poi ripeti la richiesta.',
  cannotCopy: 'Non si può modificare una copia. {why}',
  moveUp: 'Sposta tra i documenti che prepari',
  notMoved: 'Impossibile spostare il documento. Riprova.',
  planChanged:
    'Non è iniziato nulla perché un documento non si può più modificare. Guarda il motivo qui sotto e avvia di nuovo.',
  planEmpty: 'C’è un piano senza documenti che si possano avviare.',
  askAlways: 'Prima di modificare documenti che hai già, il piano viene sempre mostrato.',
  orderEdit: 'Ordine di modifica',
  orderBoth: 'Ordine di scrittura e modifica',
  turnHint: 'Finisce un documento, poi passa al successivo.',
  oneAtATime: 'Questa connessione lavora su un documento alla volta.',

  runsTurn: 'Vengono modificati uno dopo l’altro.',
  runsTogether: 'Vengono modificati contemporaneamente.',
  runsOne: 'Uno è in fase di modifica.',
  runsTurnBoth: 'Vengono scritti e modificati uno dopo l’altro.',
  runsTogetherBoth: 'Vengono scritti e modificati contemporaneamente.',
  held: '{count, plural, one {# documento è in attesa} other {# documenti sono in attesa}}.',
  doneStay: 'I documenti già finiti restano.',

  editing: 'L’IA lo sta modificando',
  stepThinking: 'Si prepara',
  stepWriting: 'Modifica il documento',
  stepBuilding: 'Inserisce le modifiche nel documento',
  stopPerson: 'Interrotto durante la modifica',
  stopClosed: 'L’app è stata chiusa durante la modifica',
  stopNoDocument: 'L’IA ha finito senza modificare il documento',

  startUnsaved: 'Contiene modifiche non salvate. Inizia quando lo salvi',
  startHeld: 'Word o un altro programma lo tiene aperto. Inizia quando viene chiuso',
  startDetached: 'È aperto in una finestra a parte. Inizia quando chiudi quella finestra',
  startAiBusy: 'Un’IA sta rispondendo nella scheda di questo documento. Inizia quando ha finito',
  startRecovery: 'Ci sono contenuti da recuperare. Inizia quando apri il documento e scegli',
  startSameDocument: 'Inizia quando finisce un altro lavoro su questo documento',
  putUnsaved: 'Le modifiche sono pronte. Vengono inserite quando salvi il documento',
  putHeld:
    'Le modifiche sono pronte. Vengono inserite quando Word o un altro programma chiude il documento',
  putDetached: 'Le modifiche sono pronte. Vengono inserite quando chiudi la finestra a parte',
  putAiBusy:
    'Le modifiche sono pronte. Vengono inserite quando l’IA nella sua scheda ha finito di rispondere',
  putRecovery:
    'Le modifiche sono pronte. Vengono inserite quando apri il documento e scegli cosa recuperare',
  putSameDocument:
    'Le modifiche sono pronte. Vengono inserite quando finisce un altro lavoro su questo documento',

  nothingToChange: 'Non c’era nulla da modificare',
  leftAsYours:
    '{count, plural, one {# punto modificato da te è rimasto com’era} other {# punti modificati da te sono rimasti com’erano}}',
  leftPlaces: '{count, plural, one {# punto non inserito} other {# punti non inseriti}}',
  madeCopied: 'Creato da una copia di {name}',

  referenceLead:
    'L’uniformazione non li modifica mai. L’IA li modifica solo dopo che premi [Inizia] in un piano.',
  sourceChanged: '{name} è cambiato da allora',
  sourcesChanged:
    '{count, plural, one {# fonte è cambiata} other {# fonti sono cambiate}} da allora',
  keepAsIs: 'Lascia com’è',
  reflect: 'Aggiorna',

  byAi: 'Modificato dall’IA: {summary}',
  revertNote: 'Solo questo documento torna com’era. Gli altri restano come sono.',
  added: 'aggiunto:',
  removed: 'eliminato:',
  emptyRow: 'Aggiunta una riga vuota',
  left: 'Non inserito',
  leftOf: 'Non inserito: {summary}',
  leftTitle: 'Non inserito in {name}: {count}',
  leftNow: 'Adesso:',
  leftWanted: 'Scritto dall’IA:',
  leftRemove: 'L’IA voleva eliminare questo testo.',
  take: 'Usa il testo dell’IA',
  takeRemove: 'Elimina questo testo',
  copy: 'Copia testo',
  copied: 'Il testo è stato copiato.',
  notCopied: 'Impossibile copiare il testo.',
  leftNote:
    'Nel frattempo hai modificato e salvato tu questi punti, quindi restano come li hai scritti. “Controllo finito” svuota anche questo elenco.',
  leftByHand: 'Se l’app non trova il posto per un testo, copialo e inseriscilo tu.',
  taken: 'Il testo dell’IA ora è nel documento.',
  takenRemove: 'Il testo è stato eliminato.',
  notTaken: 'Impossibile modificarlo.',
  readsAnew:
    'Nel frattempo il testo in quel punto è cambiato, quindi non è stato inserito nulla. L’elenco mostra il testo attuale.',
  nothingToTake: 'Qui non c’è più nulla da inserire.',

  lineStarted:
    '{count, plural, one {L’IA ha iniziato a modificare # documento.} other {L’IA ha iniziato a modificare # documenti.}}',
  lineStartedBoth:
    '{count, plural, one {L’IA ha iniziato a lavorare su # documento.} other {L’IA ha iniziato a lavorare su # documenti.}}',
  lineAll:
    '{count, plural, one {Il documento è modificato.} other {Tutti i # documenti sono modificati.}}',
  lineAllBoth:
    '{count, plural, one {Il documento è pronto.} other {Tutti i # documenti sono pronti.}}',
  lineChanged: '{count, plural, one {# punto modificato} other {# punti modificati}} in {name}.',
  lineLeft:
    'In {name}, {count, plural, one {# punto modificato da te è rimasto com’era.} other {# punti modificati da te sono rimasti com’erano.}}',
  lineLeftToo:
    '{count, plural, one {# punto modificato da te è rimasto com’era.} other {# punti modificati da te sono rimasti com’erano.}}',
  lineNothing: 'In {name} non c’era nulla da modificare.',
  lineUnsaved: '{name} contiene modifiche non salvate. L’IA attende che tu le salvi.',
  lineHeld: 'Un altro programma ha aperto {name}. L’IA attende che venga chiuso.',
  lineDetached:
    '{name} è aperto in una finestra separata. L’IA attende che quella finestra venga chiusa.',
  lineAiBusy:
    'Un’IA sta rispondendo nella scheda di {name}. Questo lavoro attende che abbia finito.',
  lineRecovery:
    'In {name} ci sono contenuti da recuperare. Apri il documento e decidi cosa farne, poi l’IA continuerà.',
  lineSameDocument: '{name} attende la fine di un altro lavoro sullo stesso documento.',

  tabChanging:
    'L’IA sta modificando questo documento. Puoi continuare a scrivere. Se qualcosa non è salvato, le modifiche aspettano che tu salvi.',
  tabReady: 'Le modifiche dell’IA sono pronte. Vengono inserite quando salvi.',
  tabChanged:
    'L’IA ha modificato {count, plural, one {# punto} other {# punti}} e ha riaperto il documento. La cronologia di annullamento è andata persa, ma qui puoi tornare indietro.',
  tabNoneChanged:
    '{count, plural, one {# punto è rimasto come l’hai scritto tu.} other {# punti sono rimasti come li hai scritti tu.}} Nient’altro è stato modificato.',
  tabCheck: 'Vedi i punti modificati',
  tabCheckLeft: 'Vedi questi punti',
  tabLine: 'Documento che l’IA sta modificando',
} satisfies Record<keyof typeof en, string>
