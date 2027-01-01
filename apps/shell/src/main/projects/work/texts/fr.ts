import type { WorkTexts } from './en'

export const fr: WorkTexts = {
  note: {
    started: 'Documents dont la rédaction a commencé : {count}',
    made: 'Document créé : {name}',
    madeAsHwpx: 'Document créé : {name}. Il n’a pas pu être créé en .hwp, il est donc en .hwpx.',
    asking: 'Questions sur {name} : {count}',
    stopped: 'Documents arrêtés : {count}',
    stoppedCannot:
      'Documents arrêtés, car ils ne peuvent pas être modifiés dans leur état actuel : {count}',
    allMade: 'Tous les nouveaux documents sont créés : {count}',
    startedChanging: 'Documents dont la modification a commencé : {count}',
    changed: 'Passages modifiés dans {name} : {count}',
    leftAsWritten: 'Passages de {name} que vous aviez modifiés et qui restent tels quels : {count}',
    nothingToChange: 'Il n’y avait rien à modifier dans {name}.',
    allChanged: 'Tous les documents sont modifiés : {count}',
    allDone: 'Tous les documents sont terminés : {count}',
    waitsUnsaved:
      '{name} contient des modifications non enregistrées. L’IA attend que vous les enregistriez.',
    waitsHeld: 'Un autre programme a ouvert {name}. L’IA attend qu’il soit fermé.',
    waitsDetached:
      '{name} est ouvert dans une fenêtre séparée. L’IA attend que cette fenêtre soit fermée.',
    waitsAiBusy: 'Une IA répond dans l’onglet de {name}. Ce travail attend qu’elle ait terminé.',
    waitsRecovery:
      '{name} contient des données à récupérer. Ouvrez le document et choisissez quoi en faire, puis l’IA continuera.',
    waitsSameDocument: '{name} attend la fin d’un autre travail sur le même document.',
    answerFailed: 'La réponse finale n’a pas pu être rédigée.',
    reflectOne: 'Reprendre les modifications de {name}',
    reflectMany: 'Reprendre les modifications des fichiers sources : {count}',
  },
  shell: {
    closingMessage: 'Certains documents ne sont pas encore terminés.',
    closingDetail:
      'Documents restants : {count}. Si vous fermez maintenant, le travail s’arrête et vous pourrez le reprendre à la prochaine ouverture de l’application.',
    stopAndClose: 'Arrêter et fermer',
    keepWriting: 'Continuer le travail',
    notifyAsking: 'Il y a des questions sur {name}.',
    notifyStopped: 'À l’arrêt : {names}',
    notifyFinished: 'Tous les nouveaux documents sont créés : {names}',
    notifyDone: 'Tous les documents sont terminés : {names}',
    moreNames: '{names} et {count} de plus',
  },
}
