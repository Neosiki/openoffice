import type { zh } from './zh'

export const de = {
  title: 'GenOffice in anderen KI-Programmen nutzen',
  who: 'Hier nutzen andere KI-Programme GenOffice.',
  desc: 'KI-Programme wie Claude Desktop, Claude Code und Codex erstellen, lesen und bearbeiten Dokumente mit GenOffice. [Verbinden] trägt GenOffice in die Einstellungsdatei dieses Programms ein.',
  empty:
    'Auf diesem PC wurde kein KI-Programm gefunden. Installieren Sie eines, starten Sie es einmal und öffnen Sie diese Seite erneut, oder nutzen Sie unten „Von Hand einrichten“.',
  stateConnected: 'Verbunden',
  stateNotConnected: 'Nicht verbunden',
  stateUpdate: 'Verbunden · Update verfügbar',
  stateOccupied: 'Ein anderes Programm nutzt denselben Namen (ieumoffice)',
  stateManual:
    'Die App kann diese Einstellungsdatei nicht ändern; tragen Sie den Eintrag selbst ein',
  connect: 'Verbinden',
  disconnect: 'Trennen',
  update: 'Aktualisieren',
  replace: 'Ersetzen',
  copySnippet: 'Eintrag kopieren',
  confirmConnect: 'Fügt in {path} einen GenOffice-Eintrag hinzu.',
  confirmConnectSkill:
    'Fügt in {path} einen GenOffice-Eintrag hinzu und installiert den Skill in {skills}.',
  confirmReplace:
    'Dieser Name startet jetzt {command}. Nach dem Ersetzen startet der Eintrag GenOffice.',
  confirmDisconnect: 'Entfernt den GenOffice-Eintrag aus {path}. Der Skill bleibt erhalten.',
  doneRestart:
    'Verbunden. Beenden Sie {app} vollständig und öffnen Sie es erneut, dann erscheinen die Werkzeuge von GenOffice.',
  doneNewChat:
    'Verbunden. Öffnen Sie in {app} einen neuen Chat (oder ein neues Fenster), dann erscheinen die Werkzeuge von GenOffice.',
  doneRemoved: 'GenOffice wurde aus {app} entfernt.',
  failed: 'Konnte nicht geändert werden: {error}',
  checkTitle: 'Verbindung prüfen',
  checkDesc:
    'Startet den Server von GenOffice einmal so, wie es ein KI-Programm tut, und prüft, ob er antwortet.',
  checkRun: 'Prüfen',
  checkRunning: 'Wird geprüft…',
  checkOk: 'Der Server von GenOffice antwortet · {n} Werkzeuge',
  checkTimeout:
    'Innerhalb von 30 Sekunden kam keine Antwort. Wenn der PC ausgelastet ist, versuchen Sie es gleich noch einmal.',
  checkFailed: 'Der Server konnte nicht gestartet werden: {detail}',
  tryTitle: 'Zum Ausprobieren',
  tryDesc: 'Öffnen Sie in einem verbundenen Programm einen neuen Chat und sagen Sie zum Beispiel:',
  guideLink: 'Anleitung für jedes Programm ansehen',
  manualToggle: 'Von Hand einrichten',
  manualDesc:
    'Für ein Programm, das nicht in der Liste steht, oder um die Einstellungen selbst einzutragen.',
  manualSkillTitle: 'Nur den Skill installieren',
  manualMcpTitle: 'MCP-Einstellungen kopieren',
} satisfies Record<keyof typeof zh, string>
