import type { en } from './en'

export const fr = {
  settings: 'Paramètres',
  back: 'Retour aux documents',
  readFailed: 'Impossible de lire ce projet.',
  tryAgain: 'Réessayer',
  newer:
    'Le contenu commun a été écrit par une version plus récente de GenOffice. Vous pouvez le consulter ici. Pour le modifier, mettez l’application à jour.',
  unwritable:
    'Impossible d’écrire dans ce dossier : le contenu commun et les listes de documents ne peuvent pas être modifiés.',
  failedMissing: 'Action impossible : cet élément n’existe plus.',
  failedUnwritable: 'Rien n’a été enregistré : impossible d’écrire dans ce dossier.',
  failedNewer:
    'Rien n’a été enregistré : le contenu commun a été écrit par une version plus récente de GenOffice.',
  failedFull: 'Il n’y a plus de place pour du contenu commun. Retirez d’abord ce qui ne sert plus.',
  failed: 'Cela n’a pas fonctionné. Réessayez.',
} satisfies Record<keyof typeof en, string>
