import type { en } from './en'

export const pl = {
  toEdit: 'Dokumenty do zmiany: {count}',
  toEditLead: 'Kopia sprzed zmian zostaje. Potem można sprawdzić każdy dokument i wycofać zmiany.',
  noneToEdit: 'Nie pozostał żaden dokument do zmiany.',
  copiedFrom: 'Zmieniona kopia pliku {name}. Formatowanie, tabele i obrazy pozostają bez zmian',
  copyLead:
    'Kopiowany dokument pozostaje bez zmian. Jeśli materiały nie mówią nic o dawnym fragmencie, AI o niego zapyta, zamiast go zostawić.',
  way: 'Sposób tworzenia',
  wayCopy: 'Zmień kopię',
  wayNew: 'Napisz od nowa',
  cannot: 'Dokumenty, które się nie zmienią: {count}',
  cannotLead: 'Uporządkuj to w dokumencie, a potem poproś jeszcze raz.',
  cannotCopy: 'Nie można zmienić kopii. {why}',
  moveUp: 'Przenieś do dokumentów, które tworzysz',
  notMoved: 'Nie udało się przenieść dokumentu. Spróbuj ponownie.',
  planChanged:
    'Nic nie rozpoczęto, bo jednego z dokumentów nie można już zmienić. Sprawdź powód poniżej i rozpocznij jeszcze raz.',
  planEmpty: 'Jest plan, w którym nie ma dokumentu do rozpoczęcia.',
  askAlways: 'Przed zmianą istniejących dokumentów plan jest zawsze pokazywany.',
  orderEdit: 'Kolejność zmian',
  orderBoth: 'Kolejność pisania i zmian',
  turnHint: 'Najpierw kończy jeden dokument, potem przechodzi do następnego.',
  oneAtATime: 'To połączenie zajmuje się po jednym dokumencie.',

  runsTurn: 'Dokumenty są zmieniane po kolei.',
  runsTogether: 'Dokumenty są zmieniane jednocześnie.',
  runsOne: 'Jeden jest teraz zmieniany.',
  runsTurnBoth: 'Dokumenty są pisane i zmieniane po kolei.',
  runsTogetherBoth: 'Dokumenty są pisane i zmieniane jednocześnie.',
  held: '{count, plural, one {# dokument czeka} few {# dokumenty czekają} many {# dokumentów czeka}}.',
  doneStay: 'Gotowe dokumenty pozostają.',

  editing: 'AI zmienia',
  stepThinking: 'Przygotowania',
  stepWriting: 'Zmienianie dokumentu',
  stepBuilding: 'Wstawianie zmian do dokumentu',
  stopPerson: 'Zatrzymany w trakcie zmian',
  stopClosed: 'Aplikacja została zamknięta w trakcie zmian',
  stopNoDocument: 'AI skończyła pracę bez zmiany dokumentu',

  startUnsaved: 'Ma niezapisane zmiany. Zacznie się po zapisaniu',
  startHeld: 'Otworzył go Word lub inny program. Zacznie się po zamknięciu',
  startDetached: 'Jest otwarty w osobnym oknie. Zacznie się po zamknięciu tego okna',
  startAiBusy: 'Na karcie tego dokumentu odpowiada AI. Zacznie się, gdy skończy',
  startRecovery: 'Jest treść do odzyskania. Zacznie się, gdy otworzysz dokument i zdecydujesz',
  startSameDocument: 'Zacznie się po zakończeniu innej pracy nad tym dokumentem',
  putUnsaved: 'Zmiany są gotowe. Trafią do dokumentu po zapisaniu',
  putHeld: 'Zmiany są gotowe. Trafią do dokumentu, gdy zamknie go Word lub inny program',
  putDetached: 'Zmiany są gotowe. Trafią do dokumentu po zamknięciu osobnego okna',
  putAiBusy: 'Zmiany są gotowe. Trafią do dokumentu, gdy AI na jego karcie skończy odpowiadać',
  putRecovery:
    'Zmiany są gotowe. Trafią do dokumentu, gdy go otworzysz i zdecydujesz o treści do odzyskania',
  putSameDocument: 'Zmiany są gotowe. Trafią do dokumentu po zakończeniu innej pracy nad nim',

  nothingToChange: 'Nie było nic do zmiany',
  leftAsYours: 'Miejsca z Twoimi zmianami pozostawione bez zmian: {count}',
  leftPlaces: 'Niewstawione miejsca: {count}',
  madeCopied: 'Powstał z kopii pliku {name}',

  referenceLead:
    'Ujednolicanie nigdy ich nie zmienia. AI zmienia je dopiero, gdy naciśniesz [Rozpocznij] w planie.',
  sourceChanged: 'Od tego czasu zmienił się plik {name}',
  sourcesChanged: 'Od tego czasu zmieniły się materiały: {count}',
  keepAsIs: 'Zostaw bez zmian',
  reflect: 'Zaktualizuj',

  byAi: 'Zmiany AI: {summary}',
  revertNote: 'Tylko ten dokument wróci do stanu sprzed zmian. Pozostałe się nie zmienią.',
  added: 'dodano:',
  removed: 'usunięto:',
  emptyRow: 'Dodano pusty wiersz',
  left: 'Niewstawione',
  leftOf: 'Niewstawione: {summary}',
  leftTitle: 'Niewstawione miejsca w {name}: {count}',
  leftNow: 'Teraz:',
  leftWanted: 'Tekst AI:',
  leftRemove: 'AI chciała usunąć ten tekst.',
  take: 'Użyj tekstu AI',
  takeRemove: 'Usuń ten tekst',
  copy: 'Kopiuj tekst',
  copied: 'Tekst skopiowano.',
  notCopied: 'Nie udało się skopiować tekstu.',
  leftNote:
    'Te miejsca zostały w międzyczasie zmienione i zapisane przez Ciebie, więc pozostają bez zmian. Przycisk „Sprawdzone” czyści też tę listę.',
  leftByHand: 'Jeśli aplikacja nie znajdzie miejsca dla tekstu, skopiuj go i wstaw samodzielnie.',
  taken: 'Tekst AI jest już w dokumencie.',
  takenRemove: 'Tekst usunięto.',
  notTaken: 'Nie udało się tego zmienić.',
  readsAnew:
    'Tekst w tym miejscu w międzyczasie się zmienił, więc nic nie wstawiono. Lista pokazuje obecny tekst.',
  nothingToTake: 'Nie ma tu już nic do wstawienia.',

  lineStarted:
    'Rozpoczęto zmienianie {count, plural, one {# dokumentu} few {# dokumentów} many {# dokumentów}}.',
  lineStartedBoth:
    'Rozpoczęto pracę nad {count, plural, one {# dokumentem} few {# dokumentami} many {# dokumentami}}.',
  lineAll:
    '{count, plural, one {Dokument jest zmieniony.} few {Wszystkie dokumenty są zmienione: #.} many {Wszystkie dokumenty są zmienione: #.}}',
  lineAllBoth:
    '{count, plural, one {Dokument jest gotowy.} few {Wszystkie dokumenty są gotowe: #.} many {Wszystkie dokumenty są gotowe: #.}}',
  lineChanged: 'Zmienione miejsca w {name}: {count}.',
  lineLeft: 'Miejsca w {name} z Twoimi zmianami, pozostawione bez zmian: {count}.',
  lineLeftToo: 'Miejsca z Twoimi zmianami, pozostawione bez zmian: {count}.',
  lineNothing: 'W pliku {name} nie było nic do zmiany.',
  lineUnsaved: 'W pliku {name} są niezapisane zmiany. AI czeka, aż je zapiszesz.',
  lineHeld: 'Inny program ma otwarty plik {name}. AI czeka na jego zamknięcie.',
  lineDetached: 'Plik {name} jest otwarty w osobnym oknie. AI czeka na zamknięcie tego okna.',
  lineAiBusy: 'AI odpowiada w karcie pliku {name}. Ta praca czeka, aż skończy.',
  lineRecovery:
    'W pliku {name} jest treść do odzyskania. Otwórz dokument i zdecyduj, co z nią zrobić, a AI będzie kontynuować.',
  lineSameDocument: '{name} czeka na zakończenie innej pracy nad tym samym dokumentem.',

  tabChanging:
    'AI zmienia ten dokument. Możesz dalej pisać. Jeśli coś nie jest zapisane, zmiany poczekają, aż zapiszesz.',
  tabReady: 'Zmiany AI są gotowe. Trafią do dokumentu po zapisaniu.',
  tabChanged:
    'AI wprowadziła zmiany (miejsca: {count}) i otworzyła dokument ponownie. Historia cofania przepadła, ale zmiany można wycofać tutaj.',
  tabNoneChanged:
    'Miejsca, które zostały takie, jak je napisano samodzielnie: {count}. Poza tym nic się nie zmieniło.',
  tabCheck: 'Pokaż zmienione miejsca',
  tabCheckLeft: 'Pokaż te miejsca',
  tabLine: 'Dokument zmieniany przez AI',
} satisfies Record<keyof typeof en, string>
