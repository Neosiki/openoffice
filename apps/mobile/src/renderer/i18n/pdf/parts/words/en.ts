import type { zh } from './zh'

export const en = {
  pdfWordsTurn: 'Turn into text',
  pdfWordsToText: 'To text',
  pdfWordsCorrect: 'You can correct wrong letters here.',
  pdfWordsNothing: 'The writing could not be read. You can type it here.',
  pdfWordsBox: 'Turn into a text box',
  pdfWordsCopy: 'Copy the text only',
  pdfWordsCopied: 'Text copied',
  pdfWordsCopyFailed: 'The text could not be copied',
  pdfWordsReading: 'Reading the handwriting',
  pdfWordsReadFailed: 'The handwriting could not be read. Try again.',
  pdfWordsTitle: 'Handwriting recognition',
  pdfWordsAbout:
    'To turn handwriting into text or to find it, recognition data (about 20 MB) has to be downloaded once. After that it works without the internet.',
  pdfWordsStays: 'What you write is read on this device only and is not sent anywhere.',
  pdfWordsMlKit:
    'On Android, Google ML Kit sends usage data such as device information, app version and error codes to Google.',
  pdfWordsWifi: 'Download on Wi‑Fi only',
  pdfWordsGet: 'Download',
  pdfWordsGetting: 'Downloading the recognition data',
  pdfWordsGettingOn: 'It goes on downloading when you close this.',
  pdfWordsReady: 'The handwriting recognition data is here',
  pdfWordsOffline: 'There is no internet connection. Connect and download again.',
  pdfWordsNoWifi:
    'There is no Wi‑Fi. Connect to Wi‑Fi, or turn off the switch above, and download again.',
  pdfWordsNoSpace: 'There is not enough storage. Free some space and download again.',
  pdfWordsNotHere: 'This device cannot read handwriting.',
  pdfWordsFailed: 'The recognition data could not be downloaded. Try again in a moment.',
  pdfWordsFind: 'Find handwriting too',
  pdfWordsFindClose: 'Do not offer to find handwriting',
  pdfWordsHit: 'Handwriting',
} as const satisfies Record<keyof typeof zh, string>
