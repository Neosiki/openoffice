import type { zh } from './zh'

export const de = {
  pdfWordsTurn: 'In Text umwandeln',
  pdfWordsToText: 'In Text',
  pdfWordsCorrect: 'Falsche Buchstaben können Sie hier korrigieren.',
  pdfWordsNothing: 'Die Schrift konnte nicht gelesen werden. Sie können den Text selbst eingeben.',
  pdfWordsBox: 'In ein Textfeld umwandeln',
  pdfWordsCopy: 'Nur den Text kopieren',
  pdfWordsCopied: 'Text kopiert',
  pdfWordsCopyFailed: 'Der Text konnte nicht kopiert werden',
  pdfWordsReading: 'Handschrift wird gelesen',
  pdfWordsReadFailed: 'Die Handschrift konnte nicht gelesen werden. Versuchen Sie es erneut.',
  pdfWordsTitle: 'Handschrifterkennung',
  pdfWordsAbout:
    'Um Handschrift in Text umzuwandeln oder zu durchsuchen, müssen einmal Erkennungsdaten (etwa 20 MB) geladen werden. Danach geht es ohne Internet.',
  pdfWordsStays: 'Was Sie schreiben, wird nur auf diesem Gerät gelesen und nirgendwohin gesendet.',
  pdfWordsMlKit:
    'Unter Android sendet Google ML Kit Nutzungsdaten wie Geräteinformationen, App-Version und Fehlercodes an Google.',
  pdfWordsWifi: 'Nur über WLAN laden',
  pdfWordsGet: 'Laden',
  pdfWordsGetting: 'Erkennungsdaten werden geladen',
  pdfWordsGettingOn: 'Der Download läuft weiter, wenn Sie dies schließen.',
  pdfWordsReady: 'Die Daten zur Handschrifterkennung sind geladen',
  pdfWordsOffline:
    'Keine Internetverbindung. Stellen Sie eine Verbindung her und laden Sie erneut.',
  pdfWordsNoWifi:
    'Kein WLAN. Verbinden Sie sich mit einem WLAN oder schalten Sie den Schalter oben aus und laden Sie erneut.',
  pdfWordsNoSpace: 'Zu wenig Speicherplatz. Schaffen Sie Platz und laden Sie erneut.',
  pdfWordsNotHere: 'Dieses Gerät kann keine Handschrift lesen.',
  pdfWordsFailed:
    'Die Erkennungsdaten konnten nicht geladen werden. Versuchen Sie es gleich noch einmal.',
  pdfWordsFind: 'Auch Handschrift durchsuchen',
  pdfWordsFindClose: 'Suche in Handschrift nicht mehr vorschlagen',
  pdfWordsHit: 'Handschrift',
} as const satisfies Record<keyof typeof zh, string>
