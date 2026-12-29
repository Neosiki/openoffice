import type { en } from './en'

export const it = {
  changed: 'Hai cambiato “{name}” in {value}.',
  changedMore:
    'Hai cambiato “{name}” in {value} e {count, plural, one {# altro valore} other {# altri valori}}.',
  left: 'In “{project}” {documents, plural, one {# altro documento ha} other {# altri documenti hanno}} ancora il contenuto vecchio in {places, plural, one {# punto} other {# punti}}.',
  linkDiffers: 'È diverso da “{label}” in {file}.',
  linkDiffersFile: 'È diverso da quello che c’è in {file}.',
  align: 'Vedi i punti da uniformare',
  keep: 'Solo in questo documento',
  openFile: 'Apri {file}',
  close: 'Chiudi',
  line: 'Contenuti comuni modificati in questo documento',
  reach: 'Premi {key} per andare a questo messaggio.',
} satisfies Record<keyof typeof en, string>
