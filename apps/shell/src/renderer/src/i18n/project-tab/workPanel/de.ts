import type { en } from './en'

export const de = {
  title: 'Aufgaben übergeben',

  lineStarted:
    '{count, plural, one {# Dokument wird} other {# Dokumente werden}} jetzt geschrieben.',
  lineMade: '{name} wurde erstellt.',
  lineMadeAsHwpx:
    '{name} wurde erstellt. Als .hwp war das nicht möglich, daher ist es eine .hwpx-Datei.',
  lineAsking: 'Zu „{name}“ gibt es {count, plural, one {# Frage} other {# Fragen}}.',
  lineStopped: '{count, plural, one {# Dokument wurde} other {# Dokumente wurden}} angehalten.',
  lineStoppedWhy:
    '{count, plural, one {# Dokument wurde} other {# Dokumente wurden}} angehalten. Grund: {why}.',
  lineAllMade:
    '{count, plural, one {Das neue Dokument ist fertig.} other {Alle # neuen Dokumente sind fertig.}}',
  lineAnswerFailed: 'Die abschließende Antwort konnte nicht geschrieben werden.',
  lineGone:
    '{name} wurde nicht gefunden. Vielleicht wurde die Datei gelöscht, umbenannt oder verschoben.',

  ruleTitle: 'In die Anweisungen aufnehmen?',
  ruleAddress: 'Der Satz enthält eine Internetadresse. Prüfen Sie, ob Sie das so wollten.',
  ruleTake: 'Aufnehmen',
  ruleDismiss: 'Nicht aufnehmen',
  ruleTaken: 'Aufgenommen',
  ruleDismissed: 'Nicht aufgenommen',

  ownTalkAi: 'Für die Unterhaltung ist in diesem Projekt {name} eingestellt.',
  ownWriteAi: 'Zum Schreiben von Dokumenten ist in diesem Projekt {name} eingestellt.',

  draftOffer: 'Mit KI entwerfen',
  draftOfferLead:
    'Dieses Projekt hat noch keine Anweisungen. Die KI kann sie anhand Ihrer Dokumente entwerfen.',
  draftTitle: 'Anweisungen entwerfen',
  draftLead:
    'Die KI liest den Anfang der gewählten Dokumente und schlägt Sätze dazu vor, wie Sie in diesem Projekt arbeiten. Was davon in die Anweisungen kommt, wählen Sie danach.',
  draftPicked: '{count} gewählt (höchstens {most})',
  draftMake: 'Entwurf erstellen',
  draftAbout: 'Worum geht es in diesem Projekt?',
  draftAboutLead:
    'Es gibt kein Dokument, das die KI lesen kann. Beschreiben Sie die Arbeit, dann entsteht der Entwurf daraus.',
  draftAboutHint: 'Zum Beispiel: jedes Frühjahr ein Workshop, dazu eine Einladung und ein Bericht',
  draftRunning:
    '{count, plural, one {# Dokument wird} other {# Dokumente werden}} gelesen und nach passenden Sätzen durchsucht…',
  draftRunningAbout: 'Aus Ihrer Beschreibung entstehen Sätze…',
  draftGoesOn: 'Das läuft weiter, auch wenn Sie diese Ansicht verlassen.',
  draftUnread: 'Die gewählten Dokumente konnten nicht gelesen werden',
  draftFilesGone: 'Die gewählten Dokumente lassen sich gerade nicht lesen. Wählen Sie andere.',
  draftNoTools:
    'Das gewählte KI-Modell kann keinen Entwurf erstellen. Wählen Sie in den Einstellungen eine andere KI.',
  draftOtherFiles: 'Andere Dokumente wählen',
  rulesTitle: 'Sätze für die Anweisungen',
  rulesLead:
    'Gefunden in {count, plural, one {# Dokument} other {# Dokumenten}}. Wählen Sie, was aufgenommen wird, und ändern Sie es bei Bedarf.',
  rulesLeadAbout:
    'Aus Ihrer Beschreibung geschrieben. Wählen Sie, was aufgenommen wird, und ändern Sie es bei Bedarf.',
  rulesNone: 'Es wurde kein Satz gefunden, der sich als Anweisung eignet.',
  ruleFromMore: '{names} und {count} weitere',
  ruleLeftOut: 'Nicht ausgewählt, weil eine Internetadresse darin steht',
  ruleHolds: 'Enthält eine Internetadresse',
  ruleField: 'Satz',
  ruleInvalid: 'Schreiben Sie einen Satz mit höchstens {most} Zeichen.',
  ruleOpen: 'Sie ändern gerade einen Satz. Schließen Sie das zuerst ab oder brechen Sie es ab.',
  rulesFoot: 'Sie können die Sätze jederzeit in den Einstellungen unter „Anweisungen“ ändern.',
  rulesAdd: '{count, plural, one {# Satz} other {# Sätze}} aufnehmen',
  rulesAdded:
    '{count, plural, one {# Satz wurde} other {# Sätze wurden}} in die Anweisungen aufgenommen.',

  whenWriting: 'Beim Schreiben von Dokumenten',
  ask: 'Plan vor dem Start anzeigen',
  askHint: 'Zeigt, wie die Arbeit aufgeteilt wurde, und wartet auf [Starten].',
  cap: 'Dokumente gleichzeitig',
  capHint: '„Automatisch“ richtet sich nach dem freien Arbeitsspeicher des PCs.',
  capAuto: 'Automatisch',
  capUpTo: 'Bis zu {count}',
  awake: 'PC beim Schreiben wach halten',
  awakeHint: 'Der Bildschirm kann sich trotzdem ausschalten.',
  notify: 'Benachrichtigen, wenn alles fertig ist oder es eine Frage gibt',
  notifyHint: 'Nur solange GenOffice nicht im Vordergrund ist.',
  settingFailed: 'Die Änderung konnte nicht gespeichert werden. Es gilt wieder der vorige Wert.',

  ais: 'Verwendete KI',
  talkAi: 'Unterhaltung',
  talkAiHint: 'Teilt die Arbeit auf und antwortet.',
  talkAiApp: 'Die in den Einstellungen gewählte KI',
  writeAi: 'Dokumente schreiben',
  writeAiHint: 'Schreibt die Dokumente, die Sie übergeben.',
  writeAiSame: 'Dieselbe wie für die Unterhaltung',
  aiCannotWrite: '{name} · kann keine Dokumente erstellen',
  writeAiNoTools: 'Dieses Modell kann keine Dokumente erstellen. Wählen Sie eine andere KI.',
  aiUnusable:
    'Diese KI ist gerade nicht nutzbar. Verbinden Sie sie oder wählen Sie eine andere. Von selbst wird nie gewechselt.',
  bothCompanies: 'Der Inhalt der Dokumente geht an beide Unternehmen: {names}.',
  alwaysAsks:
    'Mit {name} wird der Plan immer angezeigt und immer nur ein Dokument auf einmal geschrieben.',
} satisfies Record<keyof typeof en, string>
