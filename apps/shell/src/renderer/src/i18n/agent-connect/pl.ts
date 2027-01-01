import type { zh } from './zh'

export const pl = {
  title: 'Używaj GenOffice w innych programach AI',
  who: 'Tutaj inne programy AI korzystają z GenOffice.',
  desc: 'Programy AI, takie jak Claude Desktop, Claude Code i Codex, tworzą, czytają i edytują dokumenty za pomocą GenOffice. [Połącz] dodaje GenOffice do pliku ustawień tego programu.',
  empty:
    'Na tym komputerze nie znaleziono programu AI. Zainstaluj program, uruchom go raz i otwórz tę stronę ponownie albo użyj opcji „Skonfiguruj ręcznie” poniżej.',
  stateConnected: 'Połączono',
  stateNotConnected: 'Nie połączono',
  stateUpdate: 'Połączono · dostępna aktualizacja',
  stateOccupied: 'Inny program używa tej samej nazwy (ieumoffice)',
  stateManual: 'Aplikacja nie może zmienić tego pliku ustawień; dodaj wpis samodzielnie',
  connect: 'Połącz',
  disconnect: 'Rozłącz',
  update: 'Aktualizuj',
  replace: 'Zastąp',
  copySnippet: 'Kopiuj wpis',
  confirmConnect: 'Doda wpis GenOffice do {path}.',
  confirmConnectSkill: 'Doda wpis GenOffice do {path} i zainstaluje skill w {skills}.',
  confirmReplace:
    'Ta nazwa uruchamia teraz {command}. Po zastąpieniu wpis będzie uruchamiał GenOffice.',
  confirmDisconnect: 'Usunie wpis GenOffice z {path}. Skill pozostanie.',
  doneRestart:
    'Połączono. Zamknij całkowicie {app} i otwórz ponownie, aby zobaczyć narzędzia GenOffice.',
  doneNewChat:
    'Połączono. Otwórz nowy czat (lub nowe okno) w {app}, aby zobaczyć narzędzia GenOffice.',
  doneRemoved: 'Usunięto GenOffice z {app}.',
  failed: 'Nie udało się zmienić: {error}',
  checkTitle: 'Sprawdź połączenie',
  checkDesc:
    'Uruchamia raz serwer GenOffice tak, jak robi to program AI, i sprawdza, czy odpowiada.',
  checkRun: 'Sprawdź',
  checkRunning: 'Sprawdzanie…',
  checkOk: 'Serwer GenOffice odpowiada · narzędzia: {n}',
  checkTimeout:
    'Brak odpowiedzi w ciągu 30 sekund. Jeśli komputer jest zajęty, spróbuj ponownie za chwilę.',
  checkFailed: 'Nie udało się uruchomić serwera: {detail}',
  tryTitle: 'Od czego zacząć',
  tryDesc: 'Otwórz nowy czat w połączonym programie i napisz na przykład:',
  guideLink: 'Zobacz instrukcje dla każdego programu',
  manualToggle: 'Skonfiguruj ręcznie',
  manualDesc: 'Dla programu spoza listy albo gdy chcesz wpisać ustawienia samodzielnie.',
  manualSkillTitle: 'Zainstaluj tylko skill',
  manualMcpTitle: 'Kopiuj ustawienia MCP',
} satisfies Record<keyof typeof zh, string>
