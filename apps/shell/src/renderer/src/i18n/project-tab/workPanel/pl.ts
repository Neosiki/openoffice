import type { en } from './en'

export const pl = {
  title: 'Zlecanie pracy',

  lineStarted:
    'Rozpoczęto pisanie {count, plural, one {# dokumentu} few {# dokumentów} many {# dokumentów}}.',
  lineMade: 'Utworzono {name}.',
  lineMadeAsHwpx: 'Utworzono {name}. Nie dało się zapisać go jako .hwp, więc jest to plik .hwpx.',
  lineAsking:
    '{count, plural, one {Jest # pytanie} few {Są # pytania} many {Jest # pytań}} do dokumentu „{name}”.',
  lineStopped:
    'Zatrzymano {count, plural, one {# dokument} few {# dokumenty} many {# dokumentów}}.',
  lineStoppedWhy:
    'Zatrzymano {count, plural, one {# dokument} few {# dokumenty} many {# dokumentów}}. Przyczyna: {why}.',
  lineAllMade:
    '{count, plural, one {Nowy dokument jest gotowy.} few {Wszystkie nowe dokumenty są gotowe: #.} many {Wszystkie nowe dokumenty są gotowe: #.}}',
  lineAnswerFailed: 'Nie udało się napisać odpowiedzi końcowej.',
  lineGone: 'Nie znaleziono {name}. Być może plik usunięto, przeniesiono albo zmieniono mu nazwę.',

  ruleTitle: 'Dodać to do instrukcji?',
  ruleAddress: 'Zawiera adres internetowy. Sprawdź, czy na pewno o to chodziło.',
  ruleTake: 'Dodaj',
  ruleDismiss: 'Nie dodawaj',
  ruleTaken: 'Dodano',
  ruleDismissed: 'Nie dodano',

  ownTalkAi: 'W tym projekcie do rozmowy ustawiono {name}.',
  ownWriteAi: 'W tym projekcie do pisania dokumentów ustawiono {name}.',

  draftOffer: 'Przygotuj szkic z AI',
  draftOfferLead:
    'Ten projekt nie ma jeszcze instrukcji. AI może przygotować ich szkic na podstawie Twoich dokumentów.',
  draftTitle: 'Szkic instrukcji',
  draftLead:
    'AI przeczyta początek wybranych dokumentów i zaproponuje zdania o tym, jak pracujesz w tym projekcie. Potem wybierzesz, co trafi do instrukcji.',
  draftPicked: 'Wybrano {count} (najwyżej {most})',
  draftMake: 'Utwórz szkic',
  draftAbout: 'Czego dotyczy ten projekt?',
  draftAboutLead:
    'Nie ma dokumentu, który AI może przeczytać. Opisz swoją pracę, a szkic powstanie na tej podstawie.',
  draftAboutHint: 'Na przykład: co roku wiosną warsztaty, a do nich ogłoszenie i raport',
  draftRunning:
    'Czytanie {count, plural, one {# dokumentu} few {# dokumentów} many {# dokumentów}} i szukanie zdań…',
  draftRunningAbout: 'Pisanie zdań na podstawie Twojego opisu…',
  draftGoesOn: 'Praca trwa także po wyjściu z tego ekranu.',
  draftUnread: 'Nie udało się odczytać wybranych dokumentów',
  draftFilesGone: 'Wybranych dokumentów nie da się teraz odczytać. Wybierz inne.',
  draftNoTools: 'Wybrany model AI nie potrafi utworzyć szkicu. Wybierz inną AI w Ustawieniach.',
  draftOtherFiles: 'Wybierz inne dokumenty',
  rulesTitle: 'Zdania do instrukcji',
  rulesLead:
    'Znaleziono w {count, plural, one {# dokumencie} few {# dokumentach} many {# dokumentach}}. Wybierz, co dodać, i w razie potrzeby popraw.',
  rulesLeadAbout:
    'Napisano na podstawie Twojego opisu. Wybierz, co dodać, i w razie potrzeby popraw.',
  rulesNone: 'Nie znaleziono zdania, które nadawałoby się na instrukcję.',
  ruleFromMore: '{names} i jeszcze {count}',
  ruleLeftOut: 'Niezaznaczone, bo zawiera adres internetowy',
  ruleHolds: 'Zawiera adres internetowy',
  ruleField: 'Zdanie',
  ruleInvalid: 'Wpisz jedno zdanie, najwyżej {most} znaków.',
  ruleOpen: 'Trwa zmiana zdania. Najpierw ją dokończ albo anuluj.',
  rulesFoot: 'Możesz je zmienić w każdej chwili w Ustawieniach, w sekcji Instrukcje.',
  rulesAdd: 'Dodaj {count, plural, one {# zdanie} few {# zdania} many {# zdań}}',
  rulesAdded: 'Dodano do instrukcji {count, plural, one {# zdanie} few {# zdania} many {# zdań}}.',

  whenWriting: 'Podczas pisania dokumentów',
  ask: 'Pokazuj plan przed rozpoczęciem',
  askHint: 'Pokazuje, jak podzielono pracę, i czeka na [Rozpocznij].',
  cap: 'Dokumenty pisane jednocześnie',
  capHint: 'Ustawienie automatyczne zależy od wolnej pamięci komputera.',
  capAuto: 'Automatycznie',
  capUpTo: 'Najwyżej {count}',
  awake: 'Nie usypiaj komputera podczas pisania',
  awakeHint: 'Ekran nadal może się wyłączyć.',
  notify: 'Powiadamiaj, gdy praca jest skończona lub pojawi się pytanie',
  notifyHint: 'Tylko wtedy, gdy okno GenOffice nie jest na wierzchu.',
  settingFailed: 'Nie udało się zapisać zmiany. Pozostaje poprzednie ustawienie.',

  ais: 'Wybór AI',
  talkAi: 'Rozmowa',
  talkAiHint: 'Dzieli pracę i odpowiada.',
  talkAiApp: 'AI wybrana w Ustawieniach',
  writeAi: 'Pisanie dokumentów',
  writeAiHint: 'Pisze zlecone dokumenty.',
  writeAiSame: 'Ta sama co do rozmowy',
  aiCannotWrite: '{name} · nie tworzy dokumentów',
  writeAiNoTools: 'Ten model nie potrafi tworzyć dokumentów. Wybierz inną AI.',
  aiUnusable:
    'Tej AI nie można teraz użyć. Połącz ją albo wybierz inną. Nigdy nie zmienia się sama.',
  bothCompanies: 'Treść dokumentów trafia do obu firm: {names}.',
  alwaysAsks: 'Gdy wybrano {name}, plan jest zawsze pokazywany, a dokumenty powstają po jednym.',
} satisfies Record<keyof typeof en, string>
