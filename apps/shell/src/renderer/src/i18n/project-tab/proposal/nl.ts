import type { en } from './en'

export const nl = {
  title: 'Gemeenschappelijke inhoud wijzigen',
  lead: 'Alleen wat is aangevinkt, wijzigt. Je documenten blijven zoals ze zijn tot je ze gelijktrekt.',
  isNew: 'Nieuw:',
  becomes: 'wordt',
  from: 'Door AI gelezen in {file}',
  changedSince: 'De huidige waarde is gewijzigd nadat dit is voorgesteld.',
  goneSince:
    'Dit is na het voorstel uit de gemeenschappelijke inhoud gehaald. Het zou opnieuw worden toegevoegd.',
  apply: 'Wijzigen en plekken om gelijk te trekken bekijken',
  add: 'Aan de gemeenschappelijke inhoud toevoegen',
  dismiss: 'Negeren',

  applied: 'Overgenomen',
  dismissed: 'Genegeerd',
  leftOut: 'Weggelaten',
  tickedOnly: 'Alleen wat was aangevinkt, is overgenomen.',
  unknown: 'Dit voorstel is alleen te zien op de pc waarop het is gedaan.',
} satisfies Record<keyof typeof en, string>
