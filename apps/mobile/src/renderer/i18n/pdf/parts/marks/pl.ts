import type { zh } from './zh'

export const pl = {
  pdfMarksTitle: 'Spis treści i zakładki',
  pdfMarksPages: 'Strony',
  pdfMarksContents: 'Spis treści',
  pdfMarksBookmarks: 'Zakładki',
  pdfMarksToggle: 'Zakładka na tej stronie',
  pdfMarksAdd: 'Dodaj zakładkę tutaj',
  pdfMarksNone: 'Nie ma jeszcze zakładek',
  pdfMarksReading: 'Odczytywanie zakładek…',
  pdfMarksReadFailed: 'Nie udało się odczytać zakładek tego pliku',
  pdfMarksName: 'Nazwa',
  pdfMarksMore: 'Więcej dla {title}',
  pdfMarksEdit: 'Edytuj spis treści',
  pdfMarksAddHere: 'Dodaj tę stronę do spisu treści',
  pdfMarksPointHere: 'Wskaż tę stronę',
  pdfMarksDeeper: 'O poziom głębiej',
  pdfMarksHigher: 'O poziom wyżej',
  pdfMarksInsertBelow: 'Wstaw poniżej',
  pdfMarksMove: 'Przenieś {title}',
  pdfMarksFixed:
    'Tego spisu treści nie można edytować: niektóre pozycje otwierają adres internetowy lub wykonują inną czynność',
} as const satisfies Record<keyof typeof zh, string>
