import type { en } from './en'

export const fr = {
  toEdit: '{count, plural, one {# document à modifier} other {# documents à modifier}}',
  toEditLead:
    'Une copie d’avant est conservée. Vous pourrez ensuite vérifier chaque document et revenir en arrière.',
  noneToEdit: 'Il ne reste aucun document à modifier.',
  copiedFrom:
    'Copie modifiée de {name}. La mise en forme, les tableaux et les images restent tels quels',
  copyLead:
    'Le document copié reste intact. Si vos sources ne disent rien sur un ancien passage, l’IA pose la question au lieu de le laisser.',
  way: 'Façon de le créer',
  wayCopy: 'Modifier une copie',
  wayNew: 'Rédiger à neuf',
  cannot: '{count, plural, one {# document non modifié} other {# documents non modifiés}}',
  cannotLead: 'Une fois le document en ordre, refaites votre demande.',
  cannotCopy: 'Impossible d’en modifier une copie. {why}',
  moveUp: 'Mettre parmi les documents que vous créez',
  notMoved: 'Impossible de déplacer le document. Réessayez.',
  planChanged:
    'Rien n’a commencé : un document ne peut plus être modifié. Voyez la raison ci-dessous, puis recommencez.',
  planEmpty: 'Un plan ne contient aucun document à commencer.',
  askAlways: 'Avant de modifier des documents que vous avez déjà, le plan est toujours affiché.',
  orderEdit: 'Ordre de modification',
  orderBoth: 'Ordre de rédaction et de modification',
  turnHint: 'Termine un document, puis passe au suivant.',
  oneAtATime: 'Cette connexion traite un seul document à la fois.',

  runsTurn: 'Les documents sont modifiés l’un après l’autre.',
  runsTogether: 'Plusieurs documents sont modifiés en même temps.',
  runsOne: 'Un document est en cours de modification.',
  runsTurnBoth: 'Les documents sont rédigés et modifiés l’un après l’autre.',
  runsTogetherBoth: 'Plusieurs documents sont rédigés et modifiés en même temps.',
  held: '{count, plural, one {# document attend} other {# documents attendent}}.',
  doneStay: 'Les documents terminés sont conservés.',

  editing: 'L’IA le modifie',
  stepThinking: 'Préparation',
  stepWriting: 'Modifie le document',
  stepBuilding: 'Insère les modifications dans le document',
  stopPerson: 'Arrêté pendant la modification',
  stopClosed: 'L’application s’est fermée pendant la modification',
  stopNoDocument: 'L’IA s’est arrêtée sans modifier le document',

  startUnsaved: 'Il contient des modifications non enregistrées. Commence quand vous l’enregistrez',
  startHeld: 'Word ou un autre programme l’a ouvert. Commence quand il est fermé',
  startDetached: 'Il est ouvert dans une fenêtre à part. Commence quand vous fermez cette fenêtre',
  startAiBusy: 'Une IA répond dans l’onglet de ce document. Commence quand elle a terminé',
  startRecovery:
    'Du contenu peut être récupéré. Commence quand vous ouvrez le document et choisissez',
  startSameDocument: 'Commence quand un autre travail sur ce document est terminé',
  putUnsaved: 'Les modifications sont prêtes. Elles sont insérées quand vous enregistrez',
  putHeld:
    'Les modifications sont prêtes. Elles sont insérées quand Word ou un autre programme ferme le document',
  putDetached:
    'Les modifications sont prêtes. Elles sont insérées quand vous fermez la fenêtre à part',
  putAiBusy:
    'Les modifications sont prêtes. Elles sont insérées quand l’IA de l’onglet a fini de répondre',
  putRecovery:
    'Les modifications sont prêtes. Elles sont insérées quand vous ouvrez le document et décidez du contenu à récupérer',
  putSameDocument:
    'Les modifications sont prêtes. Elles sont insérées quand un autre travail sur ce document est terminé',

  nothingToChange: 'Il n’y avait rien à modifier',
  leftAsYours:
    '{count, plural, one {# endroit que vous avez modifié vous-même est resté tel quel} other {# endroits que vous avez modifiés vous-même sont restés tels quels}}',
  leftPlaces: '{count, plural, one {# endroit non inséré} other {# endroits non insérés}}',
  madeCopied: 'Créé à partir d’une copie de {name}',

  referenceLead:
    'L’harmonisation ne les modifie jamais. L’IA ne les modifie que si vous appuyez sur [Commencer] dans un plan.',
  sourceChanged: '{name} a changé depuis',
  sourcesChanged: '{count, plural, one {# source a changé} other {# sources ont changé}} depuis',
  keepAsIs: 'Laisser tel quel',
  reflect: 'Mettre à jour',

  byAi: 'Modifié par l’IA : {summary}',
  revertNote: 'Seul ce document redevient comme avant. Les autres restent tels quels.',
  added: 'ajouté :',
  removed: 'supprimé :',
  emptyRow: 'Ligne vide ajoutée',
  left: 'Non inséré',
  leftOf: 'Non inséré : {summary}',
  leftTitle: 'Non inséré dans {name} : {count}',
  leftNow: 'Maintenant :',
  leftWanted: 'Écrit par l’IA :',
  leftRemove: 'L’IA voulait supprimer ce texte.',
  take: 'Prendre le texte de l’IA',
  takeRemove: 'Supprimer ce texte',
  copy: 'Copier le texte',
  copied: 'Le texte est copié.',
  notCopied: 'Impossible de copier le texte.',
  leftNote:
    'Vous avez modifié et enregistré ces endroits vous-même entre-temps : ils restent donc tels quels. « Vérification terminée » vide aussi cette liste.',
  leftByHand:
    'Si l’application ne trouve pas la place d’un texte, copiez-le et insérez-le vous-même.',
  taken: 'Le texte de l’IA est maintenant dans le document.',
  takenRemove: 'Le texte est supprimé.',
  notTaken: 'Impossible de le modifier.',
  readsAnew:
    'Le texte à cet endroit a changé entre-temps : rien n’a été inséré. La liste montre le texte actuel.',
  nothingToTake: 'Il n’y a plus rien à insérer ici.',

  lineStarted:
    '{count, plural, one {La modification de # document a commencé.} other {La modification de # documents a commencé.}}',
  lineStartedBoth:
    '{count, plural, one {Le travail sur # document a commencé.} other {Le travail sur # documents a commencé.}}',
  lineAll: '{count, plural, one {Le document est modifié.} other {Les # documents sont modifiés.}}',
  lineAllBoth:
    '{count, plural, one {Le document est terminé.} other {Les # documents sont terminés.}}',
  lineChanged: '{count, plural, one {# endroit modifié} other {# endroits modifiés}} dans {name}.',
  lineLeft:
    'Dans {name}, {count, plural, one {# endroit que vous avez modifié vous-même est resté tel quel.} other {# endroits que vous avez modifiés vous-même sont restés tels quels.}}',
  lineLeftToo:
    '{count, plural, one {# endroit que vous avez modifié vous-même est resté tel quel.} other {# endroits que vous avez modifiés vous-même sont restés tels quels.}}',
  lineNothing: 'Il n’y avait rien à modifier dans {name}.',
  lineUnsaved:
    '{name} contient des modifications non enregistrées. L’IA attend que vous les enregistriez.',
  lineHeld: 'Un autre programme a ouvert {name}. L’IA attend qu’il soit fermé.',
  lineDetached:
    '{name} est ouvert dans une fenêtre séparée. L’IA attend que cette fenêtre soit fermée.',
  lineAiBusy: 'Une IA répond dans l’onglet de {name}. Ce travail attend qu’elle ait terminé.',
  lineRecovery:
    '{name} contient des données à récupérer. Ouvrez le document et choisissez quoi en faire, puis l’IA continuera.',
  lineSameDocument: '{name} attend la fin d’un autre travail sur le même document.',

  tabChanging:
    'L’IA modifie ce document. Vous pouvez continuer à écrire. Si quelque chose n’est pas enregistré, les modifications attendent votre enregistrement.',
  tabReady: 'Les modifications de l’IA sont prêtes. Elles sont insérées quand vous enregistrez.',
  tabChanged:
    'L’IA a modifié {count, plural, one {# endroit} other {# endroits}} et rouvert le document. L’historique d’annulation est perdu, mais vous pouvez revenir en arrière ici.',
  tabNoneChanged:
    '{count, plural, one {# endroit est resté tel que vous l’avez écrit vous-même.} other {# endroits sont restés tels que vous les avez écrits vous-même.}} Rien d’autre n’a été modifié.',
  tabCheck: 'Voir les endroits modifiés',
  tabCheckLeft: 'Voir ces endroits',
  tabLine: 'Document que l’IA modifie',
} satisfies Record<keyof typeof en, string>
