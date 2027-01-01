import type { en } from './en'

export const pl = {
  title: 'Zmienione miejsca w {name}',
  titleCount: 'Zmienione miejsca w {name}: {count}',
  lead: 'Aplikacja zachowała kopię sprzed każdej zmiany, więc zmiany można wycofać nawet po zamknięciu dokumentu. Przycisk „Sprawdzone” usuwa kopie. Po 30 dniach i tak zostaną usunięte.',
  reading: 'Odczytywanie zmienionych miejsc…',
  none: 'Nie ma zmienionych miejsc do sprawdzenia.',
  changedTo: 'zmieniono na',

  revertNote: 'Wartość we wspólnych treściach pozostanie bez zmian.',
  openNote:
    'Ten dokument jest otwarty. Otworzy się ponownie, a jego historia cofania i tekst wpisywany w panelu AI przepadną.',
  openNoteNoAi:
    'Ten dokument jest otwarty. Otworzy się ponownie, a jego historia cofania przepadnie.',
  revert: 'Wycofaj',
  ask: 'To, co zmieniono później, też przepadnie.',
  askNo: 'Anuluj',
  reverted: 'Dokument jest znowu taki jak przed zmianą.',
  revertedAt: 'Wycofano: {when}.',
  undo: 'Cofnij wycofanie',
  undone: 'Zmiany są znowu w dokumencie.',
  stuck:
    'Plik jest zmieniony, ale otwarta karta wciąż pokazuje stary tekst. Zamknij ją i otwórz dokument ponownie.',

  gone: 'Nie znaleziono pliku. Być może zmieniono jego nazwę. Można zapisać kopię sprzed ostatniej zmiany.',
  exportCopy: 'Zapisz kopię jako…',
  exportFailed: 'Nie udało się tam zapisać. Wybierz inną nazwę, nie nazwę otwartego pliku.',

  notReverted: 'Nie udało się wycofać.',
  notUndone: 'Nie udało się cofnąć wycofania.',
  whyPassword: 'Dokument ma hasło, więc nie można wycofać zmian.',
  whyNoCopy: 'Nie udało się odczytać lub utworzyć kopii.',
  whyChangedSince: 'W międzyczasie dokument zapisano. Obejrzyj go i spróbuj ponownie.',
  nothing: 'Nie ma już czego wycofać.',

  confirm: 'Sprawdzone',
} satisfies Record<keyof typeof en, string>
