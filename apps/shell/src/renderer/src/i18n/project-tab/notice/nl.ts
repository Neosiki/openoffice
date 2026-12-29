import type { en } from './en'

export const nl = {
  changed: 'Je hebt ‘{name}’ gewijzigd in {value}.',
  changedMore:
    'Je hebt ‘{name}’ gewijzigd in {value}, en nog {count, plural, one {# waarde} other {# waarden}}.',
  left: 'In ‘{project}’ {documents, plural, one {heeft # ander document} other {hebben # andere documenten}} nog de oude inhoud op {places, plural, one {# plek} other {# plekken}}.',
  linkDiffers: 'Het is anders dan ‘{label}’ in {file}.',
  linkDiffersFile: 'Het is anders dan in {file}.',
  align: 'Plekken om gelijk te trekken bekijken',
  keep: 'Alleen in dit document',
  openFile: '{file} openen',
  close: 'Sluiten',
  line: 'Gemeenschappelijke inhoud gewijzigd in dit document',
  reach: 'Druk op {key} om naar deze melding te gaan.',
} satisfies Record<keyof typeof en, string>
