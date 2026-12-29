import type { zh } from './zh'

export const de = {
  scanBookTabSource: 'Buch',
  scanBookKindLabel: 'Verarbeitungsart',
  scanBookKindDocument: 'Dokument',
  scanBookKindBook: 'Buch',
  scanBookLayoutLabel: 'Seitenlayout',
  scanBookLayoutSingle: 'Einzelseite',
  scanBookLayoutSpread: 'Doppelseite',
  scanBookOrderLabel: 'Seitenfolge',
  scanBookOrderLeftFirst: 'Links zuerst',
  scanBookOrderRightFirst: 'Rechts zuerst',
  scanBookFingerTitle: 'Finger entfernen',
  scanBookFingerHint: 'Entfernt Finger am Rand der Buchseite.',
  scanBookSplitHandleTop: 'Oberer Griff der Trennlinie',
  scanBookSplitHandleCenter: 'Mittlerer Griff der Trennlinie',
  scanBookSplitHandleBottom: 'Unterer Griff der Trennlinie',
  scanBookErrPermissionDenied:
    'Kameraberechtigung erforderlich. Bitte erlauben Sie den Kamerazugriff in den Geräteeinstellungen.',
  scanBookScope: 'Gilt für die Seiten {a} und {b}, die aus diesem Bild stammen.',
  scanBookApply: 'Anwenden',
  scanSplitCenter: 'Linie zentrieren',
} as const satisfies Record<keyof typeof zh, string>
