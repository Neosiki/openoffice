import type { en } from './en'

export const cs = {
  title: 'Změnit společný obsah',
  lead: 'Změní se jen to, co je zaškrtnuté. Dokumenty zůstanou, jak jsou, dokud je nesjednotíte.',
  isNew: 'Nové:',
  becomes: 'se změní na',
  from: 'AI to přečetla v {file}',
  changedSince: 'Současná hodnota se po tomto návrhu změnila.',
  goneSince: 'Po tomto návrhu to bylo ze společného obsahu odebráno. Přidalo by se to znovu.',
  apply: 'Změnit a zobrazit místa ke sjednocení',
  add: 'Přidat do společného obsahu',
  dismiss: 'Odmítnout',

  applied: 'Převzato',
  dismissed: 'Odmítnuto',
  leftOut: 'Vynecháno',
  tickedOnly: 'Převzalo se jen to, co bylo zaškrtnuté.',
  unknown: 'Tento návrh lze zobrazit jen na počítači, na kterém vznikl.',
} satisfies Record<keyof typeof en, string>
