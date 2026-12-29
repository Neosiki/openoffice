import type { zh } from './zh'

export const de = {
  pdfAloudMenu: 'Vorlesen',
  pdfAloudPrevious: 'Vorheriger Satz',
  pdfAloudNext: 'Nächster Satz',
  pdfAloudPlay: 'Vorlesen',
  pdfAloudPause: 'Pause',
  pdfAloudVoice: 'Stimme',
  pdfAloudVoiceNumber: 'Stimme {n} ({language})',
  pdfAloudClose: 'Vorlesen schließen',
  pdfAloudNoText: 'Es gibt keinen Text zum Vorlesen.',
  pdfAloudNoVoice:
    'Für diese Sprache ({language}) fehlt eine Stimme. Laden Sie in den Telefoneinstellungen unter Sprachausgabe eine herunter.',
  pdfAloudNoEngine: 'Dieses Telefon hat keine Sprachausgabe. Prüfen Sie die Telefoneinstellungen.',
  pdfAloudRecording: 'Während einer Aufnahme kann nicht vorgelesen werden.',
  pdfAloudFailed: 'Vorlesen fehlgeschlagen. Bitte versuchen Sie es erneut.',
} as const satisfies Record<keyof typeof zh, string>
