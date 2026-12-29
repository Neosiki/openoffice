import type { zh } from './zh'

export const pl = {
  driveTitle: 'Dysk Google',
  drivePick: 'Wybierz z Dysku Google',
  driveSearch: 'Szukaj w wybranych plikach',
  driveEmpty: 'Nie ma jeszcze plików. Kliknij „Wybierz z Dysku Google”, aby je wybrać.',
  driveNoMatches: 'Brak pasujących plików.',
  driveLoadMore: 'Pokaż więcej',
  driveGoogle: 'Format Google',
  driveReadOnly: 'Tylko do odczytu',
  driveUnsupported: 'Ta aplikacja nie może otworzyć tego rodzaju pliku.',
  driveErrNotConnected: 'Dysk Google został rozłączony. Połącz go ponownie w Ustawieniach.',
  driveErrNotFound: 'Nie znaleziono pliku. Został usunięty albo to konto go nie widzi.',
  driveErrForbidden: 'To konto nie może pobrać tego pliku.',
  driveErrTooLarge: 'Plik jest za duży, aby go otworzyć.',
  driveErrRateLimit: 'Google chwilowo wstrzymuje żądania. Spróbuj za moment.',
  driveErrNetwork: 'Nie można połączyć się z Dyskiem Google. Sprawdź połączenie z internetem.',
  driveFailDenied: 'Nie połączono, ponieważ Google na to nie zezwolił.',
  driveFailScope:
    'Nie połączono, ponieważ dostęp do Dysku nie został zaznaczony. Połącz ponownie i zaznacz pozycję Dysku.',
  driveFailTraining: 'Najpierw zaznacz powyżej pozycję o trenowaniu modeli.',
  driveConnect: 'Połącz z Dyskiem Google',
  driveDisconnect: 'Rozłącz',
  driveExpired:
    'Google zakończył połączenie: dostęp został cofnięty lub logowanie wygasło. Połącz ponownie.',
  driveAiAccess: 'Pozwól AI wyszukiwać i czytać pliki na Dysku',
  driveTrainingTitle: 'Zanim użyjesz plików z Dysku z AI',
  driveTrainingAck:
    'Trenowanie modeli jest wyłączone na kontach AI, których używam z plikami z Dysku',
  driveAskChanged: 'Plik „{name}” został zmieniony na Dysku Google po jego otwarciu.',
  driveAskReadOnly: 'Nie możesz edytować pliku „{name}” na Dysku Google.',
  driveAskGone: 'Pliku „{name}” nie ma już na Dysku Google albo to konto go nie widzi.',
  driveOverwrite: 'Zastąp na Dysku',
  driveCopy: 'Zapisz kopię na Dysku',
  driveCopySuffix: 'kopia',
  driveSavedOffice:
    '„{name}” to dokument Google, więc pozostał bez zmian. Twoje zmiany zapisano na Dysku Google jako „{copyName}”.',
  driveSavedCopy: 'Twoje zmiany zapisano na Dysku Google jako „{copyName}”.',
  driveFreeAi:
    'Pliki z Dysku nie trafiają do darmowego połączenia AI, które może na nich trenować. Najpierw wybierz inne AI',
  driveSolarFree:
    'Dopóki zgoda na wykorzystanie danych w Solar Free jest włączona, pliki z Dysku Google nie są do niego wysyłane. Wyłącz zgodę w Ustawienia → AI lub wybierz inną AI',
  driveOffHint: 'Połącz, aby otwierać i zapisywać wybrane pliki',
  driveNote: 'Widać tu tylko pliki wybrane w oknie Google. Po zapisaniu wracają na Dysk.',
  driveSaveOffice: 'zapisuje się jako plik Office',
  driveWaiting: 'czeka na przesłanie',
  driveKeptHere: 'zapisany tylko na tym urządzeniu',
  driveAdded: 'Pliki dodane do listy: {count}',
  driveErrDisk: 'Nie udało się zapisać pliku na tym urządzeniu.',
  driveNoPlay: 'Na tym urządzeniu nie ma Usług Google Play, więc nie można się połączyć.',
  driveDesc:
    'Otwieraj i edytuj pliki wybrane na Dysku; po zapisaniu wracają na Dysk. Aplikacja widzi tylko wybrane pliki.',
  driveTrainingBody:
    'Google nie pozwala wysyłać plików z Dysku do AI, która uczy na nich swoje modele. W osobistym planie ChatGPT wyłącz uczenie w Ustawienia → Kontrola danych → „Ulepszaj model dla wszystkich”. AI używana z kluczem API domyślnie się nie uczy. Darmowa AI nigdy nie otrzymuje plików z Dysku.',
  driveAiAccessDesc:
    'Czyta tylko pliki wybrane tutaj, a przeczytana treść trafia do używanej AI. Nie może ich zmieniać ani usuwać.',
  driveConnection: 'Połączenie',
  driveDisconnectNote:
    'Odłącza tylko to urządzenie; inne pozostają połączone. Aby całkiem odebrać aplikacji dostęp, usuń ją w połączeniach innych firm na koncie Google.',
  driveCopies: 'Kopie na tym urządzeniu',
  driveCopiesHint: 'Dokumenty jeszcze nieprzesłane zostają',
  driveClear: 'Wyczyść',
  driveChangedTitle: 'Plik na Dysku się zmienił',
  driveAskDetail: 'Zmiany są zapisane na tym urządzeniu. Co zrobić na Dysku?',
  driveKeep: 'Zachowaj tylko na tym urządzeniu',
  driveUploadFailed:
    'Nie udało się przesłać „{name}” na Dysk Google. Zmiany są zapisane na tym urządzeniu, a aplikacja spróbuje ponownie.',
  driveHelp1:
    'Otwórz Ustawienia → Dysk Google i naciśnij [Połącz z Dyskiem Google]. Najpierw potwierdź pozycję o uczeniu AI.',
  driveHelp2:
    'Na karcie folderów otwórz Dysk Google i naciśnij [Wybierz z Dysku Google]: otworzy się okno Google. Aplikacja widzi tylko wybrane tam pliki, które potem zostają na liście.',
  driveHelp3:
    'Zapisanie zmienia też plik na Dysku. Bez internetu zapis zostaje na tym urządzeniu, a aplikacja prześle go później. Jeśli plik na Dysku zmienił się po otwarciu, aplikacja zapyta przed zastąpieniem.',
  driveHelp4:
    'Pliki Dokumentów, Arkuszy i Prezentacji Google otwierają się jako pliki Office. Po zapisaniu oryginał zostaje bez zmian, a na Dysku powstaje nowy plik Office.',
} satisfies Record<keyof typeof zh, string>
