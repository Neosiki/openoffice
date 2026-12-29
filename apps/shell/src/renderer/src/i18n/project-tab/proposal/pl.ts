import type { en } from './en'

export const pl = {
  title: 'Zmień wspólne treści',
  lead: 'Zmieni się tylko to, co zaznaczono. Dokumenty pozostaną bez zmian, dopóki ich nie ujednolicisz.',
  isNew: 'Nowe:',
  becomes: 'zmieni się na',
  from: 'AI odczytała to w {file}',
  changedSince: 'Obecna wartość zmieniła się po tej propozycji.',
  goneSince: 'Po tej propozycji usunięto to ze wspólnych treści. Zostanie dodane na nowo.',
  apply: 'Zmień i pokaż miejsca do ujednolicenia',
  add: 'Dodaj do wspólnych treści',
  dismiss: 'Odrzuć',

  applied: 'Przyjęto',
  dismissed: 'Odrzucono',
  leftOut: 'Pominięto',
  tickedOnly: 'Przyjęto tylko to, co zaznaczono.',
  unknown: 'Tę propozycję widać tylko na komputerze, na którym powstała.',
} satisfies Record<keyof typeof en, string>
