import type { zh } from './zh'

export const it = {
  pdfAloudMenu: 'Leggi ad alta voce',
  pdfAloudPrevious: 'Frase precedente',
  pdfAloudNext: 'Frase successiva',
  pdfAloudPlay: 'Leggi',
  pdfAloudPause: 'Pausa',
  pdfAloudVoice: 'Voce',
  pdfAloudVoiceNumber: 'Voce {n} ({language})',
  pdfAloudClose: 'Chiudi la lettura',
  pdfAloudNoText: 'Non c’è testo da leggere.',
  pdfAloudNoVoice:
    'Manca una voce per questa lingua ({language}). Scaricala nelle impostazioni del telefono, alla voce sintesi vocale.',
  pdfAloudNoEngine:
    'Questo telefono non ha la sintesi vocale. Controlla le impostazioni del telefono.',
  pdfAloudRecording: 'Non è possibile leggere ad alta voce durante una registrazione.',
  pdfAloudFailed: 'Lettura non riuscita. Riprova.',
} as const satisfies Record<keyof typeof zh, string>
