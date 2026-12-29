import type { en } from './en'

export const fr = {
  changed: 'Vous avez changé « {name} » en {value}.',
  changedMore:
    'Vous avez changé « {name} » en {value}, ainsi que {count, plural, one {# autre valeur} other {# autres valeurs}}.',
  left: 'Dans « {project} », {documents, plural, one {# autre document garde} other {# autres documents gardent}} l’ancien contenu à {places, plural, one {# endroit} other {# endroits}}.',
  linkDiffers: 'C’est différent de « {label} » dans {file}.',
  linkDiffersFile: 'C’est différent de ce qui figure dans {file}.',
  align: 'Voir les endroits à harmoniser',
  keep: 'Seulement dans ce document',
  openFile: 'Ouvrir {file}',
  close: 'Fermer',
  line: 'Contenu commun modifié dans ce document',
  reach: 'Appuyez sur {key} pour accéder à ce message.',
} satisfies Record<keyof typeof en, string>
