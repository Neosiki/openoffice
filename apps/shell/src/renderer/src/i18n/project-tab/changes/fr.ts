import type { en } from './en'

export const fr = {
  title: 'Endroits modifiés dans {name}',
  titleCount: 'Endroits modifiés dans {name} : {count}',
  lead: 'L’application garde une copie d’avant chaque modification : vous pouvez revenir en arrière même après avoir fermé le document. « Vérification terminée » supprime les copies. Elles sont de toute façon supprimées au bout de 30 jours.',
  reading: 'Lecture des endroits modifiés…',
  none: 'Aucun endroit modifié à vérifier.',
  changedTo: 'devenu',

  revertNote: 'Le contenu commun garde sa valeur.',
  openNote:
    'Ce document est ouvert. Il sera rouvert, et son historique d’annulation ainsi que ce que vous étiez en train d’écrire dans le panneau IA seront perdus.',
  openNoteNoAi:
    'Ce document est ouvert. Il sera rouvert, et son historique d’annulation sera perdu.',
  revert: 'Revenir en arrière',
  ask: 'Ce qui a été modifié ensuite sera aussi perdu.',
  askNo: 'Annuler',
  reverted: 'Le document est redevenu comme avant la modification.',
  revertedAt: 'Retour en arrière : {when}.',
  undo: 'Rétablir les modifications',
  undone: 'Les modifications sont de nouveau dans le document.',
  stuck:
    'Le fichier est modifié, mais l’onglet ouvert affiche encore l’ancien texte. Fermez-le et rouvrez-le.',

  gone: 'Le fichier est introuvable. Il a peut-être été renommé. Vous pouvez enregistrer la copie d’avant la dernière modification.',
  exportCopy: 'Enregistrer la copie sous…',
  exportFailed:
    'Impossible d’enregistrer à cet endroit. Choisissez un autre nom, et pas celui d’un fichier ouvert.',

  notReverted: 'Impossible de revenir en arrière.',
  notUndone: 'Impossible de rétablir l’harmonisation.',
  whyPassword: 'Le document a un mot de passe : impossible de revenir en arrière.',
  whyNoCopy: 'La copie n’a pas pu être lue ou créée.',
  whyChangedSince: 'Le document a été enregistré entre-temps. Regardez-le, puis réessayez.',
  nothing: 'Il n’y a plus rien à annuler.',

  confirm: 'Vérification terminée',
} satisfies Record<keyof typeof en, string>
