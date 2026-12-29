import type { zh } from './zh'

export const en = {
  pdfOcrOffer: 'Some pages are scans',
  pdfOcrStart: 'Recognize text',
  pdfOcrPreparing: 'Looking for pages to read…',
  pdfOcrReading: 'Reading text… (page {page} of {total})',
  pdfOcrStop: 'Stop',
  pdfOcrStopped: 'Stopped after reading {done} of {total} pages',
  pdfOcrResume: 'Continue',
  pdfOcrRetry: 'Try again',
  pdfOcrProtected:
    'Text on scanned pages is not recognized in a password-protected document. It works in a copy unlocked with “{tool}” in PDF tools.',
  pdfOcrClose: 'Close notice',
  pdfOcrMenu: 'Recognize text on scanned pages',
  pdfOcrDone: 'All text has been read. You can now search and copy it.',
  pdfOcrDoneFailed: 'Text was read, but some pages could not be read: {pages}',
  pdfOcrNoText: 'No text was found on the scanned pages.',
  pdfOcrAllText: 'There are no pages left to recognize.',
  pdfOcrNotSaved: 'The document was saved, but the recognized text could not be added to the file.',
  pdfOcrGettingModel: 'Getting the text recognition model, needed only once…',
} as const satisfies Record<keyof typeof zh, string>
