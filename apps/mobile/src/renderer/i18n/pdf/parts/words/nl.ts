import type { zh } from './zh'

export const nl = {
  pdfWordsTurn: 'Omzetten in tekst',
  pdfWordsToText: 'Naar tekst',
  pdfWordsCorrect: 'Verkeerde letters kun je hier verbeteren.',
  pdfWordsNothing: 'Het handschrift kon niet worden gelezen. Je kunt de tekst zelf typen.',
  pdfWordsBox: 'Omzetten in tekstvak',
  pdfWordsCopy: 'Alleen de tekst kopiëren',
  pdfWordsCopied: 'Tekst gekopieerd',
  pdfWordsCopyFailed: 'De tekst kon niet worden gekopieerd',
  pdfWordsReading: 'Handschrift wordt gelezen',
  pdfWordsReadFailed: 'Het handschrift kon niet worden gelezen. Probeer het opnieuw.',
  pdfWordsTitle: 'Handschriftherkenning',
  pdfWordsAbout:
    'Om handschrift in tekst om te zetten of te doorzoeken, moeten de herkenningsgegevens (ongeveer 20 MB) één keer worden gedownload. Daarna werkt het zonder internet.',
  pdfWordsStays: 'Wat je schrijft wordt alleen op dit apparaat gelezen en nergens heen gestuurd.',
  pdfWordsMlKit:
    'Op Android stuurt Google ML Kit gebruiksgegevens zoals apparaatinformatie, app-versie en foutcodes naar Google.',
  pdfWordsWifi: 'Alleen via wifi downloaden',
  pdfWordsGet: 'Downloaden',
  pdfWordsGetting: 'Herkenningsgegevens worden gedownload',
  pdfWordsGettingOn: 'Het downloaden gaat door als je dit sluit.',
  pdfWordsReady: 'De gegevens voor handschriftherkenning zijn gedownload',
  pdfWordsOffline: 'Geen internetverbinding. Maak verbinding en download opnieuw.',
  pdfWordsNoWifi:
    'Geen wifi. Maak verbinding met wifi of zet de schakelaar hierboven uit en download opnieuw.',
  pdfWordsNoSpace: 'Te weinig opslagruimte. Maak ruimte vrij en download opnieuw.',
  pdfWordsNotHere: 'Dit apparaat kan geen handschrift lezen.',
  pdfWordsFailed: 'De herkenningsgegevens konden niet worden gedownload. Probeer het zo opnieuw.',
  pdfWordsFind: 'Ook in handschrift zoeken',
  pdfWordsFindClose: 'Zoeken in handschrift niet meer voorstellen',
  pdfWordsHit: 'Handschrift',
} as const satisfies Record<keyof typeof zh, string>
