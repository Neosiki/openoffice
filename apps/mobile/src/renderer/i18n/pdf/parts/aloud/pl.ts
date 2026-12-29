import type { zh } from './zh'

export const pl = {
  pdfAloudMenu: 'Czytaj na głos',
  pdfAloudPrevious: 'Poprzednie zdanie',
  pdfAloudNext: 'Następne zdanie',
  pdfAloudPlay: 'Czytaj',
  pdfAloudPause: 'Wstrzymaj',
  pdfAloudVoice: 'Głos',
  pdfAloudVoiceNumber: 'Głos {n} ({language})',
  pdfAloudClose: 'Zamknij czytanie',
  pdfAloudNoText: 'Nie ma tekstu do przeczytania.',
  pdfAloudNoVoice:
    'Brak głosu dla tego języka ({language}). Pobierz go w ustawieniach telefonu, w sekcji zamiany tekstu na mowę.',
  pdfAloudNoEngine:
    'Ten telefon nie ma funkcji zamiany tekstu na mowę. Sprawdź ustawienia telefonu.',
  pdfAloudRecording: 'Nie można czytać na głos podczas nagrywania.',
  pdfAloudFailed: 'Nie udało się przeczytać. Spróbuj ponownie.',
} as const satisfies Record<keyof typeof zh, string>
