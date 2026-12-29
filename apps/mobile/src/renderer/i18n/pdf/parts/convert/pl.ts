import type { zh } from './zh'

export const pl = {
  pdfConvertMenu: 'Zamień na Word, Excel lub obrazy',
  pdfConvertTitle: 'Zamień na inny format',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Obraz',
  pdfConvertText: 'Tekst',
  pdfConvertPages: 'Strony',
  pdfConvertAllPages: 'Wszystkie',
  pdfConvertThisPage: 'Ta strona',
  pdfConvertSomePages: 'Wybierz',
  pdfConvertNote:
    'Zamiana odbywa się na tym urządzeniu i nic nie jest wysyłane. Oryginał pozostaje bez zmian, powstaje nowy plik. Złożone strony mogą wyglądać inaczej.',
  pdfConvertMarks:
    'Pismo odręczne, wyróżnienia, pola tekstowe, dodane obrazy itp. nie trafiają na strony przenoszone jako tekst. Aby je zachować, zamień na obrazy.',
  pdfConvertTape: 'Tekst zakryty taśmą można przeczytać w nowym pliku.',
  pdfConvertMemos: 'Treść notatek nie trafia do nowego pliku.',
  pdfConvertMakeWord: 'Utwórz plik Word',
  pdfConvertMakeExcel: 'Utwórz plik Excel',
  pdfConvertMakePicture: 'Utwórz plik obrazu',
  pdfConvertMakeText: 'Utwórz plik tekstowy',
  pdfConvertNoText: 'Te strony to skany bez tekstu. Najpierw rozpoznaj tekst, a potem zamień.',
  pdfConvertDenied: 'Ten dokument nie zezwala na kopiowanie treści, więc nie można go zamienić.',
  pdfConvertAsPictures: 'Strony wstawione jako obrazy, bo nie udało się przenieść tekstu: {pages}',
  pdfConvertLeftOut: 'Strony, których nie udało się zamienić: {pages}',
  pdfConvertNoPassword: 'Nowy plik nie ma hasła.',
} as const satisfies Record<keyof typeof zh, string>
