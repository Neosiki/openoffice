import type { zh } from './zh'

export const en = {
  pdfMarksTitle: 'Contents and bookmarks',
  pdfMarksPages: 'Pages',
  pdfMarksContents: 'Contents',
  pdfMarksBookmarks: 'Bookmarks',
  pdfMarksToggle: 'Bookmark this page',
  pdfMarksAdd: 'Bookmark this page',
  pdfMarksNone: 'No bookmarks yet',
  pdfMarksReading: 'Reading bookmarks…',
  pdfMarksReadFailed: 'Couldn’t read this file’s bookmarks',
  pdfMarksName: 'Name',
  pdfMarksMore: 'More for {title}',
  pdfMarksEdit: 'Edit contents',
  pdfMarksAddHere: 'Add this page to the contents',
  pdfMarksPointHere: 'Point to this page',
  pdfMarksDeeper: 'Move in one level',
  pdfMarksHigher: 'Move out one level',
  pdfMarksInsertBelow: 'Insert below',
  pdfMarksMove: 'Move {title}',
  pdfMarksFixed:
    'These contents can’t be edited: some entries open a web address or do something else',
} as const satisfies Record<keyof typeof zh, string>
