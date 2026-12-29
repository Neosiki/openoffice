import type { zh } from './zh'

export const pl = {
  pdfOcrOffer: 'Niektóre strony to skany',
  pdfOcrStart: 'Rozpoznaj tekst',
  pdfOcrPreparing: 'Szukanie stron do odczytania…',
  pdfOcrReading: 'Odczytywanie tekstu… (strona {page} z {total})',
  pdfOcrStop: 'Zatrzymaj',
  pdfOcrStopped: 'Zatrzymano po odczytaniu {done} z {total} stron',
  pdfOcrResume: 'Kontynuuj',
  pdfOcrRetry: 'Spróbuj ponownie',
  pdfOcrProtected:
    'W dokumencie chronionym hasłem tekst na zeskanowanych stronach nie jest rozpoznawany. Można to zrobić w kopii odblokowanej za pomocą „{tool}” w narzędziach PDF.',
  pdfOcrClose: 'Zamknij powiadomienie',
  pdfOcrMenu: 'Rozpoznaj tekst na zeskanowanych stronach',
  pdfOcrDone: 'Odczytano cały tekst. Możesz go teraz wyszukiwać i kopiować.',
  pdfOcrDoneFailed: 'Odczytano tekst, ale niektórych stron nie udało się odczytać: {pages}',
  pdfOcrNoText: 'Na zeskanowanych stronach nie znaleziono tekstu.',
  pdfOcrAllText: 'Nie ma więcej stron do rozpoznania.',
  pdfOcrNotSaved: 'Dokument zapisano, ale rozpoznanego tekstu nie udało się dodać do pliku.',
  pdfOcrGettingModel: 'Przygotowywanie modelu rozpoznawania tekstu (tylko za pierwszym razem)…',
} as const satisfies Record<keyof typeof zh, string>
