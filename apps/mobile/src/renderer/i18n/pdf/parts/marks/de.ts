import type { zh } from './zh'

export const de = {
  pdfMarksTitle: 'Inhalt und Lesezeichen',
  pdfMarksPages: 'Seiten',
  pdfMarksContents: 'Inhalt',
  pdfMarksBookmarks: 'Lesezeichen',
  pdfMarksToggle: 'Lesezeichen für diese Seite',
  pdfMarksAdd: 'Diese Seite merken',
  pdfMarksNone: 'Noch keine Lesezeichen',
  pdfMarksReading: 'Lesezeichen werden gelesen…',
  pdfMarksReadFailed: 'Die Lesezeichen dieser Datei konnten nicht gelesen werden',
  pdfMarksName: 'Name',
  pdfMarksMore: 'Mehr für {title}',
  pdfMarksEdit: 'Inhalt bearbeiten',
  pdfMarksAddHere: 'Diese Seite in den Inhalt aufnehmen',
  pdfMarksPointHere: 'Auf diese Seite zeigen lassen',
  pdfMarksDeeper: 'Eine Ebene einrücken',
  pdfMarksHigher: 'Eine Ebene ausrücken',
  pdfMarksInsertBelow: 'Darunter einfügen',
  pdfMarksMove: '{title} verschieben',
  pdfMarksFixed:
    'Dieser Inhalt lässt sich nicht bearbeiten: Einige Einträge öffnen eine Webadresse oder führen eine andere Aktion aus',
} as const satisfies Record<keyof typeof zh, string>
