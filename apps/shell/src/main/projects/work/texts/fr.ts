import type { WorkTexts } from './en'

export const fr: WorkTexts = {
  note: {
    started: 'Documents dont la rédaction a commencé : {count}',
    made: 'Document créé : {name}',
    madeAsHwpx: 'Document créé : {name}. Il n’a pas pu être créé en .hwp, il est donc en .hwpx.',
    asking: 'Questions sur {name} : {count}',
    stopped: 'Documents arrêtés : {count}',
    allMade: 'Tous les nouveaux documents sont créés : {count}',
    answerFailed: 'La réponse finale n’a pas pu être rédigée.',
  },
  shell: {
    closingMessage: 'L’IA rédige encore des documents.',
    closingDetail:
      'Documents restants : {count}. Si vous fermez maintenant, leur rédaction s’arrête et vous pourrez la reprendre à la prochaine ouverture de l’application.',
    stopAndClose: 'Arrêter et fermer',
    keepWriting: 'Continuer la rédaction',
    notifyAsking: 'Il y a des questions sur {name}.',
    notifyStopped: 'À l’arrêt : {names}',
    notifyFinished: 'Tous les nouveaux documents sont créés : {names}',
    moreNames: '{names} et {count} de plus',
  },
}
