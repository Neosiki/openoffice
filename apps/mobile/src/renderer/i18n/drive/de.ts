import type { zh } from './zh'

export const de = {
  driveTitle: 'Google Drive',
  drivePick: 'Aus Google Drive auswählen',
  driveSearch: 'In ausgewählten Dateien suchen',
  driveEmpty:
    'Noch keine Dateien. Klicken Sie auf „Aus Google Drive auswählen“, um welche auszuwählen.',
  driveNoMatches: 'Keine passenden Dateien.',
  driveLoadMore: 'Mehr anzeigen',
  driveGoogle: 'Google-Format',
  driveReadOnly: 'Nur ansehen',
  driveUnsupported: 'Diese App kann diese Art von Datei nicht öffnen.',
  driveErrNotConnected: 'Google Drive ist getrennt. Verbinden Sie es in den Einstellungen erneut.',
  driveErrNotFound:
    'Datei nicht gefunden. Sie wurde gelöscht, oder dieses Konto kann sie nicht sehen.',
  driveErrForbidden: 'Dieses Konto darf diese Datei nicht herunterladen.',
  driveErrTooLarge: 'Die Datei ist zu groß zum Öffnen.',
  driveErrRateLimit: 'Google hält Anfragen kurz zurück. Versuchen Sie es gleich noch einmal.',
  driveErrNetwork: 'Google Drive ist nicht erreichbar. Prüfen Sie Ihre Internetverbindung.',
  driveFailDenied: 'Die Verbindung kam nicht zustande, weil Google sie nicht erlaubt hat.',
  driveFailScope:
    'Die Verbindung kam nicht zustande, weil der Drive-Zugriff nicht angehakt war. Verbinden Sie erneut und haken Sie Drive an.',
  driveFailTraining: 'Haken Sie zuerst oben den Punkt zum Modelltraining an.',
  driveConnect: 'Google Drive verbinden',
  driveDisconnect: 'Trennen',
  driveExpired:
    'Google hat die Verbindung beendet: Der Zugriff wurde entzogen oder die Anmeldung ist abgelaufen. Verbinden Sie erneut.',
  driveAiAccess: 'KI darf Dateien in Drive suchen und lesen',
  driveTrainingTitle: 'Bevor Sie Drive-Dateien mit KI verwenden',
  driveTrainingAck:
    'Das Modelltraining ist in den KI-Konten, die ich mit Drive-Dateien nutze, ausgeschaltet',
  driveAskChanged: '„{name}“ wurde nach dem Öffnen in Google Drive geändert.',
  driveAskReadOnly: 'Sie dürfen „{name}“ in Google Drive nicht bearbeiten.',
  driveAskGone:
    '„{name}“ ist nicht mehr in Google Drive, oder dieses Konto kann die Datei nicht sehen.',
  driveOverwrite: 'In Drive überschreiben',
  driveCopy: 'Kopie in Drive speichern',
  driveCopySuffix: 'Kopie',
  driveSavedOffice:
    '„{name}“ ist ein Google-Dokument und wurde daher nicht verändert. Ihre Änderungen wurden in Google Drive als „{copyName}“ gespeichert.',
  driveSavedCopy: 'Ihre Änderungen wurden in Google Drive als „{copyName}“ gespeichert.',
  driveFreeAi:
    'Drive-Dateien gehen nicht an eine kostenlose KI-Verbindung, die damit trainieren kann. Wählen Sie zuerst eine andere KI',
  driveSolarFree:
    'Solange die Einwilligung zur Datennutzung für Solar Free eingeschaltet ist, werden Google-Drive-Dateien nicht an Solar Free gesendet. Schalten Sie die Einwilligung unter Einstellungen → KI aus oder wählen Sie eine andere KI',
  driveOffHint: 'Verbinden, um ausgewählte Dateien zu öffnen und zu speichern',
  driveNote:
    'Hier stehen nur die Dateien, die Sie im Google-Fenster ausgewählt haben. Beim Speichern kommen sie zurück in Drive.',
  driveSaveOffice: 'wird als Office-Datei gespeichert',
  driveWaiting: 'wartet auf das Hochladen',
  driveKeptHere: 'nur auf diesem Gerät gespeichert',
  driveAdded: 'Zur Liste hinzugefügte Dateien: {count}',
  driveErrDisk: 'Die Datei konnte nicht auf diesem Gerät gespeichert werden.',
  driveNoPlay:
    'Auf diesem Gerät fehlen die Google Play-Dienste, daher ist keine Verbindung möglich.',
  driveDesc:
    'Öffnen und bearbeiten Sie die Dateien, die Sie in Drive auswählen; beim Speichern kommen sie zurück in Drive. Die App sieht nur die ausgewählten Dateien.',
  driveTrainingBody:
    'Google erlaubt nicht, Drive-Dateien an eine KI zu senden, die damit ihre Modelle trainiert. Schalten Sie das Training bei einem persönlichen ChatGPT-Tarif unter Einstellungen → Datenkontrolle → „Das Modell für alle verbessern“ aus. KI mit API-Schlüssel trainiert standardmäßig nicht. Kostenlose KI erhält nie Drive-Dateien.',
  driveAiAccessDesc:
    'Sie liest nur die hier ausgewählten Dateien; das Gelesene geht an die KI, die Sie verwenden. Ändern oder löschen kann sie nichts.',
  driveConnection: 'Verbindung',
  driveDisconnectNote:
    'Es wird nur dieses Gerät getrennt; andere Geräte bleiben verbunden. Um der App den Zugriff ganz zu entziehen, löschen Sie sie in Ihrem Google-Konto unter den Drittanbieter-Verbindungen.',
  driveCopies: 'Kopien auf diesem Gerät',
  driveCopiesHint: 'Noch nicht hochgeladene Dokumente bleiben erhalten',
  driveClear: 'Leeren',
  driveChangedTitle: 'Die Datei in Drive wurde geändert',
  driveAskDetail: 'Ihre Änderungen sind auf diesem Gerät gespeichert. Was soll in Drive geschehen?',
  driveKeep: 'Nur auf diesem Gerät behalten',
  driveUploadFailed:
    '„{name}“ konnte nicht in Google Drive hochgeladen werden. Ihre Änderungen sind auf diesem Gerät gespeichert, und die App versucht es erneut.',
  driveHelp1:
    'Öffnen Sie Einstellungen → Google Drive und tippen Sie auf [Google Drive verbinden]. Bestätigen Sie vorher den Punkt zum KI-Training.',
  driveHelp2:
    'Öffnen Sie im Ordner-Tab Google Drive und tippen Sie auf [Aus Google Drive auswählen]: Das Google-Fenster öffnet sich. Die App sieht nur die dort ausgewählten Dateien; diese bleiben danach in der Liste.',
  driveHelp3:
    'Beim Speichern ändert sich auch die Datei in Drive. Ohne Internet bleibt der Stand auf diesem Gerät, und die App lädt ihn später hoch. Wurde die Datei in Drive nach dem Öffnen geändert, fragt die App vor dem Überschreiben.',
  driveHelp4:
    'Dateien aus Google Docs, Tabellen und Präsentationen werden als Office-Dateien geöffnet. Beim Speichern bleibt das Original unverändert, und in Drive entsteht eine neue Office-Datei.',
} satisfies Record<keyof typeof zh, string>
