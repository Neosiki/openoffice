import type { en } from './en'

export const it = {
  title: 'Punti modificati in {name}',
  titleCount: 'Punti modificati in {name}: {count}',
  lead: 'L’app ha conservato una copia di prima di ogni uniformazione, così puoi tornare indietro anche dopo aver chiuso il documento. “Controllo finito” elimina le copie. Dopo 30 giorni vengono eliminate comunque.',
  reading: 'Lettura dei punti modificati…',
  none: 'Non ci sono punti modificati da controllare.',
  changedTo: 'è diventato',

  revertNote: 'I contenuti comuni mantengono il loro valore.',
  openNote:
    'Questo documento è aperto. Verrà riaperto e andranno persi la cronologia di annullamento e ciò che stavi scrivendo nel pannello IA.',
  openNoteNoAi:
    'Questo documento è aperto. Verrà riaperto e andrà persa la cronologia di annullamento.',
  revert: 'Torna indietro',
  ask: 'Andrà perso anche ciò che è stato modificato dopo.',
  askNo: 'Annulla',
  reverted: 'Il documento è tornato a prima dell’uniformazione.',
  revertedAt: 'Tornato indietro: {when}.',
  undo: 'Ripristina l’uniformazione',
  undone: 'Il documento è di nuovo uniformato.',
  stuck:
    'Il file è modificato, ma la scheda aperta mostra ancora il testo vecchio. Chiudila e riapri il documento.',

  gone: 'File non trovato. Forse è stato rinominato. Puoi salvare la copia di prima dell’ultima uniformazione.',
  exportCopy: 'Salva la copia con nome…',
  exportFailed:
    'Impossibile salvare lì. Scegli un altro nome, diverso da quello di un file aperto.',

  notReverted: 'Impossibile tornare indietro.',
  notUndone: 'Impossibile ripristinare l’uniformazione.',
  whyPassword: 'Il documento ha una password, quindi non si può tornare indietro.',
  whyNoCopy: 'Impossibile leggere o creare la copia.',
  whyChangedSince: 'Nel frattempo il documento è stato salvato. Guardalo e riprova.',
  nothing: 'Non c’è più niente da annullare.',

  confirm: 'Controllo finito',
} satisfies Record<keyof typeof en, string>
