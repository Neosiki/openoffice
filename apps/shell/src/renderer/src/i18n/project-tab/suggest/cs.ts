import type { en } from './en'

export const cs = {
  title: 'Hodnoty, které se v dokumentech opakují',
  titleCount: 'Hodnoty, které se v dokumentech opakují: {count}',
  lead: 'Přidejte je do společného obsahu. Když pak jednu změníte, aplikace najde místa ke sjednocení. Byly nalezeny na tomto počítači.',
  reading: 'Procházení dokumentů…',
  none: 'Žádná další hodnota se ve více dokumentech neopakuje.',
  take: 'Přidat „{name}“',
  name: 'Název pro {value}',
  used: '{documents, plural, one {# dokument} few {# dokumenty} other {# dokumentů}}, {places, plural, one {# místo} few {# místa} other {# míst}}',
  link: 'Stejné jako „{label}“ v {file}. Propojte je a aplikace vás upozorní, když se ta buňka změní.',
  dismiss: 'Příště nezobrazovat',
  dismissed: '„{name}“ se už nebude zobrazovat.',
  more: 'Zobrazit další ({count})',
  textHint: 'Text, třeba místo konání, můžete přidat sami.',
  cancel: 'Zrušit',
  add: 'Přidat {count, plural, one {# hodnotu} few {# hodnoty} other {# hodnot}}',
} satisfies Record<keyof typeof en, string>
