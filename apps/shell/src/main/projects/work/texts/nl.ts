import type { WorkTexts } from './en'

export const nl: WorkTexts = {
  note: {
    started: 'Documenten waarvan het schrijven is begonnen: {count}',
    made: '{name} is gemaakt',
    madeAsHwpx: '{name} is gemaakt. Als .hwp lukte het niet, dus het is .hwpx.',
    asking: 'Vragen over {name}: {count}',
    stopped: 'Gestopte documenten: {count}',
    allMade: 'Alle nieuwe documenten zijn gemaakt: {count}',
    answerFailed: 'Het afsluitende antwoord kon niet worden geschreven.',
  },
  shell: {
    closingMessage: 'De AI schrijft nog documenten.',
    closingDetail:
      'Documenten over: {count}. Als je nu sluit, stoppen ze. De volgende keer dat je de app opent, kun je ze hervatten.',
    stopAndClose: 'Stoppen en sluiten',
    keepWriting: 'Doorgaan met schrijven',
    notifyAsking: 'Er zijn vragen over {name}.',
    notifyStopped: 'Gestopt: {names}',
    notifyFinished: 'Alle nieuwe documenten zijn gemaakt: {names}',
    moreNames: '{names} en nog {count}',
  },
}
