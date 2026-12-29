import type { en } from './en'

export const nl = {
  title: 'Werk overdragen',

  lineStarted:
    '{count, plural, one {AI is begonnen met het schrijven van # document.} other {AI is begonnen met het schrijven van # documenten.}}',
  lineMade: '{name} is gemaakt.',
  lineMadeAsHwpx: '{name} is gemaakt. Als .hwp lukte het niet, dus het is een .hwpx-bestand.',
  lineAsking: '{count, plural, one {Er is # vraag} other {Er zijn # vragen}} over {name}.',
  lineStopped: '{count, plural, one {# document is} other {# documenten zijn}} gestopt.',
  lineStoppedWhy:
    '{count, plural, one {# document is} other {# documenten zijn}} gestopt. Reden: {why}.',
  lineAllMade:
    '{count, plural, one {Het nieuwe document is gemaakt.} other {Alle # nieuwe documenten zijn gemaakt.}}',
  lineAnswerFailed: 'Het afsluitende antwoord kon niet worden geschreven.',
  lineGone: '{name} is niet gevonden. Misschien is het verwijderd, hernoemd of verplaatst.',

  ruleTitle: 'Dit aan de instructies toevoegen?',
  ruleAddress: 'Er staat een internetadres in. Controleer of je hier zelf om hebt gevraagd.',
  ruleTake: 'Toevoegen',
  ruleDismiss: 'Niet toevoegen',
  ruleTaken: 'Toegevoegd',
  ruleDismissed: 'Niet toegevoegd',

  ownTalkAi: 'Dit project is ingesteld om {name} te gebruiken voor de chat.',
  ownWriteAi: 'Dit project is ingesteld om {name} te gebruiken voor het schrijven van documenten.',

  draftOffer: 'Concept maken met AI',
  draftOfferLead:
    'Dit project heeft nog geen instructies. AI kan een concept maken op basis van de documenten die je hebt.',
  draftTitle: 'Concept voor de instructies',
  draftLead:
    'De AI leest het begin van de documenten die je kiest en stelt zinnen voor over hoe je in dit project werkt. Daarna kies je zelf wat erin komt.',
  draftPicked: '{count} van hoogstens {most} gekozen',
  draftMake: 'Concept maken',
  draftAbout: 'Wat voor werk is dit project?',
  draftAboutLead:
    'Er is geen document dat de AI kan lezen. Beschrijf het werk, dan gaat de AI daarvan uit.',
  draftAboutHint: 'Bijvoorbeeld: elk voorjaar een workshop, met een aankondiging en een verslag',
  draftRunning: '{count, plural, one {# document} other {# documenten}} lezen en zinnen zoeken…',
  draftRunningAbout: 'Zinnen schrijven op basis van je beschrijving…',
  draftGoesOn: 'Het gaat door als je dit scherm verlaat.',
  draftUnread: 'De gekozen documenten konden niet worden gelezen',
  draftFilesGone: 'De gekozen documenten kunnen nu niet worden gelezen. Kies andere.',
  draftNoTools: 'Het gekozen AI-model kan geen concept maken. Kies een andere AI bij Instellingen.',
  draftOtherFiles: 'Andere documenten kiezen',
  rulesTitle: 'Zinnen voor de instructies',
  rulesLead:
    '{count, plural, one {Gevonden in # document.} other {Gevonden in # documenten.}} Kies wat erin komt en pas het zo nodig aan.',
  rulesLeadAbout:
    'Geschreven op basis van je beschrijving. Kies wat erin komt en pas het zo nodig aan.',
  rulesNone: 'Er is geen zin gevonden die als instructie kan dienen.',
  ruleFromMore: '{names} en nog {count}',
  ruleLeftOut: 'Niet gekozen omdat er een internetadres in staat',
  ruleHolds: 'Bevat een internetadres',
  ruleField: 'Zin',
  ruleInvalid: 'Vul één zin van hoogstens {most} tekens in.',
  ruleOpen: 'Je bent een zin aan het wijzigen. Rond dat eerst af of annuleer het.',
  rulesFoot: 'Je kunt ze altijd wijzigen bij Instellingen, onder Instructies.',
  rulesAdd: '{count, plural, one {# zin} other {# zinnen}} toevoegen',
  rulesAdded:
    '{count, plural, one {# zin is} other {# zinnen zijn}} aan de instructies toegevoegd.',

  whenWriting: 'Bij het schrijven van documenten',
  ask: 'Het plan tonen voordat het begint',
  askHint: 'Laat zien hoe het werk is verdeeld en wacht tot je op [Beginnen] klikt.',
  cap: 'Documenten tegelijk',
  capHint: 'Automatisch hangt af van het vrije geheugen van de pc.',
  capAuto: 'Automatisch',
  capUpTo: 'Hoogstens {count}',
  awake: 'De pc wakker houden tijdens het schrijven',
  awakeHint: 'Het scherm kan wel uitgaan.',
  notify: 'Melding geven als het klaar is of als er een vraag is',
  notifyHint: 'Alleen als GenOffice niet op de voorgrond staat.',
  settingFailed: 'De wijziging kon niet worden opgeslagen. Alles is zoals het was.',

  ais: 'AI om te gebruiken',
  talkAi: 'Chat',
  talkAiHint: 'Verdeelt het werk en antwoordt.',
  talkAiApp: 'De AI die bij Instellingen is gekozen',
  writeAi: 'Documenten schrijven',
  writeAiHint: 'Schrijft de documenten die je overdraagt.',
  writeAiSame: 'Dezelfde als voor de chat',
  aiCannotWrite: '{name} · kan geen documenten maken',
  writeAiNoTools: 'Dit model kan geen documenten maken. Kies een andere AI.',
  aiUnusable:
    'Deze AI kan nu niet worden gebruikt. Verbind deze AI of kies een andere. De app wisselt nooit vanzelf van AI.',
  bothCompanies: 'Wat in de documenten staat, gaat naar beide bedrijven: {names}.',
  alwaysAsks:
    'Met {name} wordt het plan altijd getoond en wordt er één document tegelijk geschreven.',
} satisfies Record<keyof typeof en, string>
