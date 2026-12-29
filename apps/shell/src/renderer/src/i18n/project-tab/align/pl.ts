import type { en } from './en'

export const pl = {
  title: 'Miejsca do ujednolicenia',
  titleCount: 'Miejsca do ujednolicenia: {count}',
  lead: 'Wspólne treści się zmieniły, a w tych miejscach są jeszcze stare. Każdy dokument zachowa swój sposób zapisu.',
  reading: 'Szukanie miejsc do ujednolicenia…',

  short: 'Jak teraz skracać zamiast „{short}”?',
  shortSave: 'Użyj',

  tickDocument: 'Wszystkie pewne miejsca w {name}',
  places: '{count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  picked: '{picked} z {count}',
  openNote:
    'Ten dokument jest otwarty. Ujednolicenie usunie jego historię cofania i tekst wpisywany w panelu AI.',
  openNoteNoAi: 'Ten dokument jest otwarty. Ujednolicenie usunie jego historię cofania.',
  tracked:
    'W tym dokumencie włączono śledzenie zmian albo zostały w nim śledzone zmiany. Zmiany wprowadzane przez aplikację nie są śledzone, więc nic nie jest zaznaczone, dopóki tego nie zaznaczysz.',
  becomes: 'zmieni się na',
  keep: 'Zostaw bez zmian',
  released: 'Odznaczono, bo nie da się tego zmienić razem z wybranym miejscem.',

  near: 'Podobny tekst',
  nearLead:
    'To może być stara treść, ale zapisana w sposób, którego aplikacja nie zna. Aplikacja jej nie zmienia.',
  nearMore: 'i jeszcze {count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  manual: 'Do ręcznej zmiany',
  kept: 'Pozostawiono bez zmian: {count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  keptAgain: 'Pokaż ponownie',
  unread: 'Dokumenty, których nie udało się odczytać',
  references:
    'Stare treści są też w {count, plural, one {# materiale źródłowym} few {# materiałach źródłowych} many {# materiałach źródłowych}} (bez zmian).',

  local: 'Szukanie i zmiany odbywają się na tym komputerze. Limit AI się nie zużywa.',
  localNoAi: 'Szukanie i zmiany odbywają się na tym komputerze.',
  willKeep:
    '{count, plural, one {# odznaczone pewne miejsce pozostanie bez zmian i nie będzie} few {# odznaczone pewne miejsca pozostaną bez zmian i nie będą} many {# odznaczonych pewnych miejsc pozostanie bez zmian i nie będzie}} już liczone jako stare.',
  later: 'Później',
  align: 'Ujednolić {count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  aligning: 'Ujednolicanie…',

  busy: 'Trwa jeszcze inne ujednolicanie. Spróbuj ponownie za chwilę.',
  stale:
    'W międzyczasie wspólne treści się zmieniły, więc miejsca wyszukano ponownie. Sprawdź je i naciśnij przycisk jeszcze raz.',
  broken: 'Coś poszło nie tak podczas ujednolicania. Poniżej widać, co teraz zostało.',

  done: 'Ujednolicono: {done}',
  doneSome: 'Ujednolicono: {done}, nie ujednolicono: {failed}',
  changed: 'Ujednolicono {count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',
  notAligned: 'Nie ujednolicono',
  changedSince: 'W międzyczasie dokument się zmienił, więc jego miejsca wyszukano ponownie.',
  stuck:
    'Plik jest ujednolicony, ale otwarta karta wciąż pokazuje stary tekst. Zamknij ją i otwórz dokument ponownie.',
  left: 'Wciąż stare: {list}.',
  leftAt: '{where} ({count, plural, one {# miejsce} few {# miejsca} many {# miejsc}})',
  leftMore: 'jeszcze {count, plural, one {# miejsce} few {# miejsca} many {# miejsc}}',

  lookingAgain: 'Szukanie tego, co zostało…',
  lookFailed: 'Nie udało się wyszukać tego, co zostało.',
  closing:
    'Ujednolicono {places, plural, one {# miejsce} few {# miejsca} many {# miejsc}} w {documents, plural, one {# dokumencie} few {# dokumentach} many {# dokumentach}} spośród tych, które tworzysz.',
  noneLeft: 'Nie ma już starych treści w sposobach zapisu znanych aplikacji.',
  noneLeftHere: 'W tym dokumencie nie ma już starych treści w sposobach zapisu znanych aplikacji.',
  noneLeftOf: '{names}: nie ma już starych treści w sposobach zapisu znanych aplikacji.',
  notLooked: 'Określenia takie jak „dwa tygodnie temu” i tekst na obrazach nie są wyszukiwane.',
  remaining: 'Co zostało: {list}.',
  remainingOld:
    '{count, plural, one {# stare miejsce} few {# stare miejsca} many {# starych miejsc}}',
  remainingCheck: '{count, plural, one {# miejsce} few {# miejsca} many {# miejsc}} do decyzji',
  remainingNear:
    '{count, plural, one {# podobny tekst} few {# podobne teksty} many {# podobnych tekstów}}',
  remainingManual:
    '{count, plural, one {# miejsce} few {# miejsca} many {# miejsc}} do ręcznej zmiany',
  remainingKept: '{count, plural, one {# miejsce} few {# miejsca} many {# miejsc}} bez zmian',
  remainingUnread:
    '{count, plural, one {# nieodczytany dokument} few {# nieodczytane dokumenty} many {# nieodczytanych dokumentów}}',

  slideNumber: 'Slajd {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Treść',
  areaTable: 'Tabela',
  areaHeader: 'Nagłówek',
  areaFooter: 'Stopka',
  areaFootnote: 'Przypis dolny',
  areaEndnote: 'Przypis końcowy',
  areaTextbox: 'Pole tekstowe',
  areaComment: 'Komentarz',
  areaSlide: 'Slajd',
  areaNotes: 'Notatki',
  areaMaster: 'Wzorzec slajdów',
  areaChart: 'Wykres',
  areaCell: 'Komórka',
  areaSheetHeader: 'Nagłówek lub stopka',
  areaSheetName: 'Nazwa arkusza',
  areaFormula: 'Formuła',
  areaField: 'Pole',
  areaTopic: 'Temat',
  areaTopicNote: 'Notatka do tematu',
  areaCode: 'Kod',
  areaFileName: 'Nazwa pliku',
  areaOther: 'Inne miejsce',

  whyOtherYearWord: 'Wcześniej są słowa takie jak „w zeszłym roku”, więc może chodzić o inny rok.',
  whyOtherYearNearby: 'W tym samym akapicie jest inny rok.',
  whyTwoDigitYear: 'Rok ma tylko dwie cyfry, więc to może nie być data.',
  whyNoWeekday: 'Obok nie ma dnia tygodnia, więc to może nie być data.',
  whyWrongWeekday: 'Dzień tygodnia obok nie pasuje do tej daty.',
  whyUnknownWeekday: 'Dnia tygodnia obok nie da się zapisać na nowo. Sprawdź go samodzielnie.',
  whyDayMonthOrder: 'Nie wiadomo, która liczba to dzień, a która miesiąc.',
  whyNoMeridiem: 'Nie wiadomo, czy chodzi o godzinę przed południem, czy po południu.',
  whyRange: 'To jeden koniec zakresu, który po zmianie może się nie zgadzać.',
  whyBareNumber: 'To liczba bez waluty, więc to może nie być kwota.',
  whyInexact: 'Nowej kwoty nie da się dokładnie zapisać w tej jednostce.',
  whyPartOfWord: 'To może być część innego słowa.',
  whyNoShort: 'Nowa wartość nie ma formy skróconej, więc trafi tu pełny tekst.',
  whySameAsOther: 'To samo co obecna wartość: {names}.',
  whyTwoItems:
    'Tutaj zmienia się jako „{name}”. Tę samą starą wartość miało też „{names}”, więc można wybrać tylko jedno z nich.',
  whyRepeatedColumn:
    'Ta sama data powtarza się w całej kolumnie, jak w księdze lub grafiku dyżurów.',
  whyNumberCell: 'Inne komórki mogą używać tej liczby w obliczeniach.',
  whyKeptBefore: 'To miejsce zostało już wcześniej pozostawione bez zmian.',

  manualFormula: 'To część formuły.',
  manualSheetName: 'To nazwa arkusza.',
  manualAutoDate: 'Tę datę program wstawia sam.',
  manualField: 'To część pola.',
  manualChartData: 'Pochodzi z danych wykresu.',
  manualCode: 'Jest w kodzie albo w części strony, której nie widać.',
  manualEncoding: 'Plik nie jest zapisany jako UTF-8.',
  manualFormat: 'Aplikacja nie zmienia plików w tym formacie.',
  manualFileName: 'Jest w nazwie pliku.',
} satisfies Record<keyof typeof en, string>
