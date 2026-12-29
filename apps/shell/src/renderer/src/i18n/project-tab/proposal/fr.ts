import type { en } from './en'

export const fr = {
  title: 'Modifier le contenu commun',
  lead: 'Seul ce qui est coché change. Vos documents restent tels quels jusqu’à ce que vous les harmonisiez.',
  isNew: 'Nouveau :',
  becomes: 'devient',
  from: 'Lu par l’IA dans {file}',
  changedSince: 'La valeur actuelle a changé depuis cette proposition.',
  goneSince:
    'Cet élément a été retiré du contenu commun depuis la proposition. Il serait ajouté à nouveau.',
  apply: 'Modifier et voir les endroits à harmoniser',
  add: 'Ajouter au contenu commun',
  dismiss: 'Ignorer',

  applied: 'Repris',
  dismissed: 'Ignoré',
  leftOut: 'Non repris',
  tickedOnly: 'Seul ce qui était coché a été repris.',
  unknown: 'Cette proposition n’est visible que sur le PC où elle a été faite.',
} satisfies Record<keyof typeof en, string>
