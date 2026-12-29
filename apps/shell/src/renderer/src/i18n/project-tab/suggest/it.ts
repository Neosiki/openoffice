import type { en } from './en'

export const it = {
  title: 'Valori che si ripetono nei documenti',
  titleCount: 'Valori che si ripetono nei documenti: {count}',
  lead: 'Inseriscili nei contenuti comuni: quando ne cambi uno, l’app trova i punti da uniformare. Sono stati trovati su questo PC.',
  reading: 'Esame dei documenti…',
  none: 'Non ci sono altri valori che si ripetono in più documenti.',
  take: 'Inserisci “{name}”',
  name: 'Nome per {value}',
  used: '{documents, plural, one {# documento} other {# documenti}}, {places, plural, one {# punto} other {# punti}}',
  link: 'Uguale a “{label}” in {file}. Collegali e l’app ti avvisa quando quella cella cambia.',
  dismiss: 'Non mostrare più',
  dismissed: '“{name}” non verrà più mostrato.',
  more: 'Mostra altri {count}',
  textHint: 'Il testo, come un luogo, puoi aggiungerlo tu.',
  cancel: 'Annulla',
  add: 'Aggiungi {count, plural, one {# valore} other {# valori}}',
} satisfies Record<keyof typeof en, string>
