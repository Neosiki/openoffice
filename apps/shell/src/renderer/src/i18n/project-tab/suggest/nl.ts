import type { en } from './en'

export const nl = {
  title: 'Waarden die in de documenten terugkomen',
  titleCount: 'Waarden die in de documenten terugkomen: {count}',
  lead: 'Neem ze op in de gemeenschappelijke inhoud. Wijzig je er dan een, dan zoekt de app de plekken die gelijkgetrokken moeten worden. Ze zijn op deze pc gevonden.',
  reading: 'Documenten doorzoeken…',
  none: 'Er is geen andere waarde die in meerdere documenten terugkomt.',
  take: '‘{name}’ opnemen',
  name: 'Naam voor {value}',
  used: '{documents, plural, one {# document} other {# documenten}}, {places, plural, one {# plek} other {# plekken}}',
  link: 'Hetzelfde als ‘{label}’ in {file}. Koppel ze, dan laat de app het weten als die cel verandert.',
  dismiss: 'Niet meer tonen',
  dismissed: '‘{name}’ wordt niet meer getoond.',
  more: 'Nog {count} tonen',
  textHint: 'Tekst, zoals een plaats, kun je zelf toevoegen.',
  cancel: 'Annuleren',
  add: '{count, plural, one {# waarde} other {# waarden}} toevoegen',
} satisfies Record<keyof typeof en, string>
