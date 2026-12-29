import type { zh } from './zh'

export const pl = {
  pdfWordsTurn: 'Zamień na tekst',
  pdfWordsToText: 'Na tekst',
  pdfWordsCorrect: 'Błędne litery możesz tu poprawić.',
  pdfWordsNothing: 'Nie udało się odczytać pisma. Możesz wpisać tekst.',
  pdfWordsBox: 'Zamień na pole tekstowe',
  pdfWordsCopy: 'Kopiuj tylko tekst',
  pdfWordsCopied: 'Skopiowano tekst',
  pdfWordsCopyFailed: 'Nie udało się skopiować tekstu',
  pdfWordsReading: 'Odczytywanie pisma odręcznego',
  pdfWordsReadFailed: 'Nie udało się odczytać pisma odręcznego. Spróbuj ponownie.',
  pdfWordsTitle: 'Rozpoznawanie pisma',
  pdfWordsAbout:
    'Aby zamienić pismo odręczne na tekst lub je przeszukać, trzeba raz pobrać dane rozpoznawania (około 20 MB). Potem działa to bez internetu.',
  pdfWordsStays:
    'To, co piszesz, jest odczytywane tylko na tym urządzeniu i nigdzie nie jest wysyłane.',
  pdfWordsMlKit:
    'W systemie Android Google ML Kit wysyła do Google dane o użyciu, takie jak informacje o urządzeniu, wersja aplikacji i kody błędów.',
  pdfWordsWifi: 'Pobieraj tylko przez Wi‑Fi',
  pdfWordsGet: 'Pobierz',
  pdfWordsGetting: 'Pobieranie danych rozpoznawania',
  pdfWordsGettingOn: 'Pobieranie trwa dalej po zamknięciu tego okna.',
  pdfWordsReady: 'Pobrano dane rozpoznawania pisma',
  pdfWordsOffline: 'Brak połączenia z internetem. Połącz się i pobierz ponownie.',
  pdfWordsNoWifi:
    'Brak Wi‑Fi. Połącz się z Wi‑Fi lub wyłącz przełącznik powyżej i pobierz ponownie.',
  pdfWordsNoSpace: 'Za mało miejsca. Zwolnij miejsce i pobierz ponownie.',
  pdfWordsNotHere: 'To urządzenie nie może odczytywać pisma odręcznego.',
  pdfWordsFailed: 'Nie udało się pobrać danych rozpoznawania. Spróbuj ponownie za chwilę.',
  pdfWordsFind: 'Szukaj też w piśmie odręcznym',
  pdfWordsFindClose: 'Nie proponuj szukania w piśmie odręcznym',
  pdfWordsHit: 'Pismo odręczne',
} as const satisfies Record<keyof typeof zh, string>
