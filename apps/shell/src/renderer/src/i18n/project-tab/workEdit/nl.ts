import type { en } from './en'

export const nl = {
  toEdit: '{count, plural, one {# document om te wijzigen} other {# documenten om te wijzigen}}',
  toEditLead:
    'Er blijft een kopie van vóór de wijziging bewaard. Daarna kun je elk document controleren en terugdraaien.',
  noneToEdit: 'Er is geen document meer over om te wijzigen.',
  copiedFrom: 'Gewijzigde kopie van {name}. Opmaak, tabellen en afbeeldingen blijven zoals ze zijn',
  copyLead:
    'Het gekopieerde document blijft zoals het is. Als je materiaal niets zegt over een oude passage, vraagt de AI ernaar in plaats van die te laten staan.',
  way: 'Manier van maken',
  wayCopy: 'Kopie wijzigen',
  wayNew: 'Nieuw schrijven',
  cannot:
    '{count, plural, one {# document wordt niet gewijzigd} other {# documenten worden niet gewijzigd}}',
  cannotLead: 'Breng het document eerst in orde en vraag het dan opnieuw.',
  cannotCopy: 'Een kopie ervan wijzigen kan niet. {why}',
  moveUp: 'Naar de documenten die je maakt',
  notMoved: 'Het document kon niet worden verplaatst. Probeer het opnieuw.',
  planChanged:
    'Er is niets begonnen, omdat een document niet meer gewijzigd kan worden. Bekijk hieronder waarom en begin dan opnieuw.',
  planEmpty: 'Er is een plan zonder document dat kan beginnen.',
  askAlways: 'Voordat documenten die je al hebt worden gewijzigd, wordt het plan altijd getoond.',
  orderEdit: 'Volgorde van wijzigen',
  orderBoth: 'Volgorde van schrijven en wijzigen',
  turnHint: 'Maakt eerst een document af en gaat dan door met het volgende.',
  oneAtATime: 'Deze verbinding werkt aan één document tegelijk.',

  runsTurn: 'Ze worden na elkaar gewijzigd.',
  runsTogether: 'Ze worden tegelijk gewijzigd.',
  runsOne: 'Er wordt er nu één gewijzigd.',
  runsTurnBoth: 'Ze worden na elkaar geschreven en gewijzigd.',
  runsTogetherBoth: 'Ze worden tegelijk geschreven en gewijzigd.',
  held: '{count, plural, one {# document wacht} other {# documenten wachten}}.',
  doneStay: 'De documenten die al klaar zijn, blijven bewaard.',

  editing: 'AI wijzigt het',
  stepThinking: 'Bereidt zich voor',
  stepWriting: 'Wijzigt het document',
  stepBuilding: 'Zet de wijzigingen in het document',
  stopPerson: 'Gestopt tijdens het wijzigen',
  stopClosed: 'De app werd gesloten tijdens het wijzigen',
  stopNoDocument: 'De AI stopte zonder het document te wijzigen',

  startUnsaved: 'Er zijn wijzigingen die niet zijn opgeslagen. Begint als je opslaat',
  startHeld: 'Word of een ander programma heeft het geopend. Begint als het daar wordt gesloten',
  startDetached: 'Het is geopend in een eigen venster. Begint als je dat venster sluit',
  startAiBusy: 'Er antwoordt een AI in het tabblad van dit document. Begint als die klaar is',
  startRecovery: 'Er is inhoud om te herstellen. Begint als je het document opent en kiest',
  startSameDocument: 'Begint als ander werk aan dit document klaar is',
  putUnsaved: 'De wijzigingen zijn klaar. Ze komen erin als je het document opslaat',
  putHeld:
    'De wijzigingen zijn klaar. Ze komen erin als Word of een ander programma het document sluit',
  putDetached: 'De wijzigingen zijn klaar. Ze komen erin als je het eigen venster sluit',
  putAiBusy:
    'De wijzigingen zijn klaar. Ze komen erin als de AI in het tabblad klaar is met antwoorden',
  putRecovery:
    'De wijzigingen zijn klaar. Ze komen erin als je het document opent en kiest wat er wordt hersteld',
  putSameDocument:
    'De wijzigingen zijn klaar. Ze komen erin als ander werk aan dit document klaar is',

  nothingToChange: 'Er hoefde niets te worden gewijzigd',
  leftAsYours:
    '{count, plural, one {# plek die je zelf hebt bewerkt, is zo gelaten} other {# plekken die je zelf hebt bewerkt, zijn zo gelaten}}',
  leftPlaces: '{count, plural, one {# plek niet ingevoegd} other {# plekken niet ingevoegd}}',
  madeCopied: 'Gemaakt van een kopie van {name}',

  referenceLead:
    'Bij het gelijktrekken worden ze nooit gewijzigd. AI wijzigt ze pas als je in een plan op [Beginnen] klikt.',
  sourceChanged: '{name} is sindsdien gewijzigd',
  sourcesChanged: '{count, plural, one {# bron is} other {# bronnen zijn}} sindsdien gewijzigd',
  keepAsIs: 'Zo laten',
  reflect: 'Bijwerken',

  byAi: 'Gewijzigd door AI: {summary}',
  revertNote: 'Alleen dit document wordt weer zoals het was. De andere blijven zoals ze zijn.',
  added: 'toegevoegd:',
  removed: 'verwijderd:',
  emptyRow: 'Lege rij toegevoegd',
  left: 'Niet ingevoegd',
  leftOf: 'Niet ingevoegd: {summary}',
  leftTitle: 'Niet ingevoegd in {name}: {count}',
  leftNow: 'Nu:',
  leftWanted: 'Door AI geschreven:',
  leftRemove: 'De AI wilde deze tekst verwijderen.',
  take: 'Tekst van AI gebruiken',
  takeRemove: 'Deze tekst verwijderen',
  copy: 'Tekst kopiëren',
  copied: 'De tekst is gekopieerd.',
  notCopied: 'De tekst kon niet worden gekopieerd.',
  leftNote:
    'Deze plekken heb je intussen zelf bewerkt en opgeslagen, dus ze blijven zoals je ze schreef. ‘Klaar met controleren’ maakt ook deze lijst leeg.',
  leftByHand: 'Vindt de app geen plek voor een tekst, kopieer die dan en voeg hem zelf in.',
  taken: 'De tekst van de AI staat nu in het document.',
  takenRemove: 'De tekst is verwijderd.',
  notTaken: 'Wijzigen lukte niet.',
  readsAnew:
    'De tekst op die plek is intussen gewijzigd, dus er is niets ingevoegd. De lijst toont hoe die nu luidt.',
  nothingToTake: 'Daar valt niets meer in te voegen.',

  lineStarted:
    '{count, plural, one {AI is begonnen met het wijzigen van # document.} other {AI is begonnen met het wijzigen van # documenten.}}',
  lineStartedBoth:
    '{count, plural, one {AI is begonnen aan # document.} other {AI is begonnen aan # documenten.}}',
  lineAll:
    '{count, plural, one {Het document is gewijzigd.} other {Alle # documenten zijn gewijzigd.}}',
  lineAllBoth:
    '{count, plural, one {Het document is klaar.} other {Alle # documenten zijn klaar.}}',
  lineChanged: '{count, plural, one {# plek} other {# plekken}} gewijzigd in {name}.',
  lineLeft:
    'In {name}: {count, plural, one {# plek die je zelf hebt bewerkt, is zo gelaten.} other {# plekken die je zelf hebt bewerkt, zijn zo gelaten.}}',
  lineLeftToo:
    '{count, plural, one {# plek die je zelf hebt bewerkt, is zo gelaten.} other {# plekken die je zelf hebt bewerkt, zijn zo gelaten.}}',
  lineNothing: 'In {name} hoefde niets te worden gewijzigd.',
  lineUnsaved: '{name} heeft wijzigingen die niet zijn opgeslagen. De AI wacht tot je ze opslaat.',
  lineHeld: 'Een ander programma heeft {name} geopend. De AI wacht tot het wordt gesloten.',
  lineDetached:
    '{name} is geopend in een apart venster. De AI wacht tot dat venster wordt gesloten.',
  lineAiBusy:
    'Een AI is aan het antwoorden in het tabblad van {name}. Dit werk wacht tot die klaar is.',
  lineRecovery:
    'Er is inhoud te herstellen in {name}. Open het document en kies wat je ermee doet, dan gaat de AI verder.',
  lineSameDocument: '{name} wacht tot ander werk aan hetzelfde document klaar is.',

  tabChanging:
    'AI wijzigt dit document. Je kunt gewoon doorschrijven. Is er iets niet opgeslagen, dan wachten de wijzigingen tot je opslaat.',
  tabReady: 'De wijzigingen van de AI zijn klaar. Ze komen erin als je opslaat.',
  tabChanged:
    'AI heeft {count, plural, one {# plek} other {# plekken}} gewijzigd en het document opnieuw geopend. De geschiedenis voor ongedaan maken is weg, maar hier kun je de wijzigingen terugdraaien.',
  tabNoneChanged:
    '{count, plural, one {# plek is gebleven zoals je die zelf schreef.} other {# plekken zijn gebleven zoals je ze zelf schreef.}} Verder is er niets gewijzigd.',
  tabCheck: 'Gewijzigde plekken bekijken',
  tabCheckLeft: 'Deze plekken bekijken',
  tabLine: 'Document dat AI wijzigt',
} satisfies Record<keyof typeof en, string>
