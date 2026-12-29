import type { en } from './en'

export const fr = {
  title: 'Paramètres',
  general: 'Général',
  folder: 'Dossier',
  switches: 'Ce que l’IA lit et retient',
  gone: 'Ce projet n’est plus dans la liste. Vous pouvez ajouter de nouveau son dossier depuis l’Accueil, sous Projets.',
  list: 'Liste des projets',

  homeOld: '{count, plural, one {# ancien contenu} other {# anciens contenus}}',
  homeToConfirm: '{count, plural, one {# document} other {# documents}} à vérifier',
} satisfies Record<keyof typeof en, string>
