import type { zh } from './zh'

export const en = {
  pdfConvertMenu: 'Convert to Word, Excel or pictures',
  pdfConvertTitle: 'Convert to another format',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Picture',
  pdfConvertText: 'Text',
  pdfConvertPages: 'Pages',
  pdfConvertAllPages: 'All',
  pdfConvertThisPage: 'This page',
  pdfConvertSomePages: 'Choose',
  pdfConvertNote:
    'Converted on this device and never sent anywhere. The original stays as it is and a new file is made. Complex pages may look different.',
  pdfConvertMarks:
    'Handwriting, highlights, text boxes, added pictures and the like are left out of pages carried over as text. To keep them, convert to pictures.',
  pdfConvertTape: 'Text covered with tape can be read in the new file.',
  pdfConvertMemos: 'What memos say is not in the new file.',
  pdfConvertMakeWord: 'Create Word file',
  pdfConvertMakeExcel: 'Create Excel file',
  pdfConvertMakePicture: 'Create picture file',
  pdfConvertMakeText: 'Create text file',
  pdfConvertNoText: 'These pages are scans without text. Recognize the text first, then convert.',
  pdfConvertDenied:
    'This document does not allow its content to be copied, so it cannot be converted.',
  pdfConvertAsPictures:
    'Pages kept as pictures because their text could not be carried over: {pages}',
  pdfConvertLeftOut: 'Pages that could not be carried over: {pages}',
  pdfConvertNoPassword: 'The new file has no password.',
} as const satisfies Record<keyof typeof zh, string>
