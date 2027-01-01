import type { WorkTexts } from './en'

export const nl: WorkTexts = {
  note: {
    started: 'Documenten waarvan het schrijven is begonnen: {count}',
    made: '{name} is gemaakt',
    madeAsHwpx: '{name} is gemaakt. Als .hwp lukte het niet, dus het is .hwpx.',
    asking: 'Vragen over {name}: {count}',
    stopped: 'Gestopte documenten: {count}',
    stoppedCannot: 'Gestopte documenten die in hun huidige staat niet te wijzigen zijn: {count}',
    allMade: 'Alle nieuwe documenten zijn gemaakt: {count}',
    startedChanging: 'Documenten waarvan het wijzigen is begonnen: {count}',
    changed: 'Gewijzigde plekken in {name}: {count}',
    leftAsWritten: 'Plekken in {name} die je zelf had bewerkt en die zo zijn gebleven: {count}',
    nothingToChange: 'In {name} hoefde niets te worden gewijzigd.',
    allChanged: 'Alle documenten zijn gewijzigd: {count}',
    allDone: 'Alle documenten zijn klaar: {count}',
    waitsUnsaved:
      '{name} heeft wijzigingen die niet zijn opgeslagen. De AI wacht tot je ze opslaat.',
    waitsHeld: 'Een ander programma heeft {name} geopend. De AI wacht tot het wordt gesloten.',
    waitsDetached:
      '{name} is geopend in een apart venster. De AI wacht tot dat venster wordt gesloten.',
    waitsAiBusy:
      'Een AI is aan het antwoorden in het tabblad van {name}. Dit werk wacht tot die klaar is.',
    waitsRecovery:
      'Er is inhoud te herstellen in {name}. Open het document en kies wat je ermee doet, dan gaat de AI verder.',
    waitsSameDocument: '{name} wacht tot ander werk aan hetzelfde document klaar is.',
    answerFailed: 'Het afsluitende antwoord kon niet worden geschreven.',
    reflectOne: 'Wijzigingen uit {name} overnemen',
    reflectMany: 'Wijzigingen uit de bronbestanden overnemen: {count}',
  },
  shell: {
    closingMessage: 'Sommige documenten zijn nog niet klaar.',
    closingDetail:
      'Documenten over: {count}. Als je nu sluit, stoppen ze. De volgende keer dat je de app opent, kun je ze hervatten.',
    stopAndClose: 'Stoppen en sluiten',
    keepWriting: 'Doorgaan met werken',
    notifyAsking: 'Er zijn vragen over {name}.',
    notifyStopped: 'Gestopt: {names}',
    notifyFinished: 'Alle nieuwe documenten zijn gemaakt: {names}',
    notifyDone: 'Alle documenten zijn klaar: {names}',
    moreNames: '{names} en nog {count}',
  },
}
