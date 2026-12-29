import type { en } from './en'

export const pl = {
  title: 'Wartości powtarzające się w dokumentach',
  titleCount: 'Wartości powtarzające się w dokumentach: {count}',
  lead: 'Dodaj je do wspólnych treści, a po zmianie jednej z nich aplikacja znajdzie miejsca do ujednolicenia. Znaleziono je na tym komputerze.',
  reading: 'Przeglądanie dokumentów…',
  none: 'Nie ma innych wartości powtarzających się w kilku dokumentach.',
  take: 'Dodaj „{name}”',
  name: 'Nazwa dla {value}',
  used: '{documents, plural, one {# dokument} few {# dokumenty} many {# dokumentów}}, {places, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  link: 'To samo co „{label}” w {file}. Połącz je, a aplikacja da znać, gdy ta komórka się zmieni.',
  dismiss: 'Nie pokazuj więcej',
  dismissed: '„{name}” nie będzie już pokazywane.',
  more: 'Pokaż jeszcze {count}',
  textHint: 'Tekst, na przykład miejsce, możesz dodać samodzielnie.',
  cancel: 'Anuluj',
  add: 'Dodaj {count, plural, one {# wartość} few {# wartości} many {# wartości}}',
} satisfies Record<keyof typeof en, string>
