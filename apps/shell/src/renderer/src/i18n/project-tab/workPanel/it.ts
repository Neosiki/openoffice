import type { en } from './en'

export const it = {
  title: 'Affidare un lavoro',

  lineStarted:
    '{count, plural, one {L’IA ha iniziato a scrivere # documento.} other {L’IA ha iniziato a scrivere # documenti.}}',
  lineMade: 'Documento creato: {name}.',
  lineMadeAsHwpx:
    'Documento creato: {name}. Non è stato possibile crearlo come .hwp, quindi è un file .hwpx.',
  lineAsking: '{count, plural, one {C’è # domanda} other {Ci sono # domande}} su {name}.',
  lineStopped: '{count, plural, one {# documento interrotto} other {# documenti interrotti}}.',
  lineStoppedWhy:
    '{count, plural, one {# documento interrotto} other {# documenti interrotti}}. Motivo: {why}.',
  lineAllMade:
    '{count, plural, one {Il nuovo documento è pronto.} other {Tutti i # nuovi documenti sono pronti.}}',
  lineAnswerFailed: 'Non è stato possibile scrivere la risposta finale.',
  lineGone: '{name} non è stato trovato. Forse è stato eliminato, rinominato o spostato.',

  ruleTitle: 'Aggiungere questo alle istruzioni?',
  ruleAddress: 'Contiene un indirizzo Internet. Controlla di averlo chiesto tu.',
  ruleTake: 'Aggiungi',
  ruleDismiss: 'Non aggiungere',
  ruleTaken: 'Aggiunto',
  ruleDismissed: 'Non aggiunto',

  ownTalkAi: 'Questo progetto è impostato per usare {name} nella chat.',
  ownWriteAi: 'Questo progetto è impostato per usare {name} nella scrittura dei documenti.',

  draftOffer: 'Crea bozza con l’IA',
  draftOfferLead:
    'Questo progetto non ha ancora istruzioni. L’IA può prepararne una bozza dai documenti che hai.',
  draftTitle: 'Bozza delle istruzioni',
  draftLead:
    'L’IA legge l’inizio dei documenti che scegli e propone frasi su come lavori in questo progetto. Poi scegli tu quali aggiungere.',
  draftPicked: 'Scelti: {count} su un massimo di {most}',
  draftMake: 'Crea una bozza',
  draftAbout: 'Che tipo di lavoro è questo progetto?',
  draftAboutLead:
    'Non ci sono documenti che l’IA possa leggere. Descrivi il lavoro e l’IA partirà da lì.',
  draftAboutHint: 'Per esempio: un workshop ogni primavera, con un avviso e un resoconto',
  draftRunning:
    'Lettura di {count, plural, one {# documento} other {# documenti}} e ricerca di frasi…',
  draftRunningAbout: 'Scrittura di frasi dalla tua descrizione…',
  draftGoesOn: 'Continua anche se lasci questa schermata.',
  draftUnread: 'Impossibile leggere i documenti scelti',
  draftFilesGone: 'I documenti scelti non si possono leggere in questo momento. Scegline altri.',
  draftNoTools:
    'Il modello di IA scelto non può creare una bozza. Scegli un’altra IA in Impostazioni.',
  draftOtherFiles: 'Scegli altri documenti',
  rulesTitle: 'Frasi per le istruzioni',
  rulesLead:
    '{count, plural, one {Trovate in # documento.} other {Trovate in # documenti.}} Scegli quelle da aggiungere e modificale se serve.',
  rulesLeadAbout:
    'Scritte dalla tua descrizione. Scegli quelle da aggiungere e modificale se serve.',
  rulesNone: 'Non è stata trovata nessuna frase adatta come istruzione.',
  ruleFromMore: '{names} e altri {count}',
  ruleLeftOut: 'Non scelta perché contiene un indirizzo Internet',
  ruleHolds: 'Contiene un indirizzo Internet',
  ruleField: 'Frase',
  ruleInvalid: 'Scrivi una sola frase di massimo {most} caratteri.',
  ruleOpen: 'Stai modificando una frase. Prima completa o annulla la modifica.',
  rulesFoot: 'Puoi modificarle in qualsiasi momento in Impostazioni, sotto Istruzioni.',
  rulesAdd: 'Aggiungi {count, plural, one {# frase} other {# frasi}}',
  rulesAdded: '{count, plural, one {# frase aggiunta} other {# frasi aggiunte}} alle istruzioni.',

  whenWriting: 'Quando si scrivono documenti',
  ask: 'Mostra il piano prima di iniziare',
  askHint: 'Mostra come è stato suddiviso il lavoro e aspetta che tu prema [Inizia].',
  cap: 'Documenti contemporaneamente',
  capHint: 'Automatico dipende dalla memoria libera del PC.',
  capAuto: 'Automatico',
  capUpTo: 'Fino a {count}',
  awake: 'Tieni attivo il PC durante la scrittura',
  awakeHint: 'Lo schermo può comunque spegnersi.',
  notify: 'Avvisa alla fine o se c’è una domanda',
  notifyHint: 'Solo quando GenOffice non è in primo piano.',
  settingFailed: 'Impossibile salvare la modifica. Tutto è rimasto come prima.',

  ais: 'IA da usare',
  talkAi: 'Chat',
  talkAiHint: 'Suddivide il lavoro e risponde.',
  talkAiApp: 'L’IA scelta in Impostazioni',
  writeAi: 'Scrittura dei documenti',
  writeAiHint: 'Scrive i documenti che affidi.',
  writeAiSame: 'La stessa della chat',
  aiCannotWrite: '{name} · non può creare documenti',
  writeAiNoTools: 'Questo modello non può creare documenti. Scegli un’altra IA.',
  aiUnusable:
    'Questa IA non si può usare in questo momento. Collegala o scegline un’altra. Non viene mai sostituita automaticamente.',
  bothCompanies: 'Il contenuto dei documenti va a entrambe le aziende: {names}.',
  alwaysAsks: 'Con {name} il piano viene sempre mostrato e si scrive un documento alla volta.',
} satisfies Record<keyof typeof en, string>
