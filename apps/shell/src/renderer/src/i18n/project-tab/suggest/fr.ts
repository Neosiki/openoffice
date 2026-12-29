import type { en } from './en'

export const fr = {
  title: 'Valeurs répétées dans les documents',
  titleCount: 'Valeurs répétées dans les documents : {count}',
  lead: 'Ajoutez-les au contenu commun : dès que vous en modifiez une, l’application trouve les endroits à harmoniser. Elles ont été trouvées sur ce PC.',
  reading: 'Examen des documents…',
  none: 'Aucune autre valeur n’est répétée dans plusieurs documents.',
  take: 'Ajouter « {name} »',
  name: 'Nom de {value}',
  used: '{documents, plural, one {# document} other {# documents}}, {places, plural, one {# endroit} other {# endroits}}',
  link: 'Identique à « {label} » dans {file}. Créez un lien, et l’application vous prévient quand cette cellule change.',
  dismiss: 'Ne plus afficher',
  dismissed: '« {name} » ne s’affichera plus.',
  more: 'En afficher {count} de plus',
  textHint: 'Vous pouvez ajouter vous-même du texte, comme un lieu.',
  cancel: 'Annuler',
  add: 'Ajouter {count, plural, one {# valeur} other {# valeurs}}',
} satisfies Record<keyof typeof en, string>
