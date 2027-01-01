import type { WorkTexts } from './en'

export const pl: WorkTexts = {
  note: {
    started: 'Rozpoczęto pisanie dokumentów: {count}',
    made: 'Utworzono {name}',
    madeAsHwpx: 'Utworzono {name}. Nie dało się zapisać go jako .hwp, więc jest to plik .hwpx.',
    asking: 'Pytania do dokumentu „{name}”: {count}',
    stopped: 'Zatrzymane dokumenty: {count}',
    stoppedCannot: 'Zatrzymane dokumenty, których w obecnym stanie nie można zmienić: {count}',
    allMade: 'Wszystkie nowe dokumenty są gotowe: {count}',
    startedChanging: 'Rozpoczęto zmienianie dokumentów: {count}',
    changed: 'Zmienione miejsca w pliku {name}: {count}',
    leftAsWritten:
      'Miejsca w pliku {name}, które zmieniono ręcznie i które zostały bez zmian: {count}',
    nothingToChange: 'W pliku {name} nie było nic do zmiany.',
    allChanged: 'Wszystkie dokumenty są zmienione: {count}',
    allDone: 'Wszystkie dokumenty są gotowe: {count}',
    waitsUnsaved: 'W pliku {name} są niezapisane zmiany. AI czeka, aż je zapiszesz.',
    waitsHeld: 'Inny program ma otwarty plik {name}. AI czeka na jego zamknięcie.',
    waitsDetached: 'Plik {name} jest otwarty w osobnym oknie. AI czeka na zamknięcie tego okna.',
    waitsAiBusy: 'AI odpowiada w karcie pliku {name}. Ta praca czeka, aż skończy.',
    waitsRecovery:
      'W pliku {name} jest treść do odzyskania. Otwórz dokument i zdecyduj, co z nią zrobić, a AI będzie kontynuować.',
    waitsSameDocument: '{name} czeka na zakończenie innej pracy nad tym samym dokumentem.',
    answerFailed: 'Nie udało się napisać odpowiedzi końcowej.',
    reflectOne: 'Uwzględnij zmiany z pliku {name}',
    reflectMany: 'Uwzględnij zmiany z plików źródłowych: {count}',
  },
  shell: {
    closingMessage: 'Niektóre dokumenty nie są jeszcze gotowe.',
    closingDetail:
      'Pozostałe dokumenty: {count}. Jeśli zamkniesz teraz, praca nad nimi się zatrzyma. Możesz ją wznowić po następnym otwarciu aplikacji.',
    stopAndClose: 'Zatrzymaj i zamknij',
    keepWriting: 'Pracuj dalej',
    notifyAsking: 'Są pytania do dokumentu „{name}”.',
    notifyStopped: 'Zatrzymano: {names}',
    notifyFinished: 'Wszystkie nowe dokumenty są gotowe: {names}',
    notifyDone: 'Wszystkie dokumenty są gotowe: {names}',
    moreNames: '{names} i jeszcze {count}',
  },
}
