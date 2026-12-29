import type { en } from './en'

export const pl = {
  settings: 'Ustawienia',
  back: 'Wróć do dokumentów',
  readFailed: 'Nie udało się odczytać tego projektu.',
  tryAgain: 'Spróbuj ponownie',
  newer:
    'Wspólne treści zapisała nowsza wersja GenOffice. Tutaj można je tylko przeglądać. Aby je zmienić, zaktualizuj aplikację.',
  unwritable:
    'W tym folderze nie można zapisywać, więc nie da się zmienić wspólnych treści ani list dokumentów.',
  failedMissing: 'Nie udało się: tego elementu już nie ma.',
  failedUnwritable: 'Nie zapisano: w tym folderze nie można zapisywać.',
  failedNewer: 'Nie zapisano: wspólne treści zapisała nowsza wersja GenOffice.',
  failedFull: 'Nie ma już miejsca na wspólne treści. Najpierw coś usuń.',
  failed: 'Nie udało się. Spróbuj ponownie.',
} satisfies Record<keyof typeof en, string>
