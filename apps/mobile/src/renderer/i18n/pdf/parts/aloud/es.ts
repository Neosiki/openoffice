import type { zh } from './zh'

export const es = {
  pdfAloudMenu: 'Leer en voz alta',
  pdfAloudPrevious: 'Frase anterior',
  pdfAloudNext: 'Frase siguiente',
  pdfAloudPlay: 'Leer',
  pdfAloudPause: 'Pausa',
  pdfAloudVoice: 'Voz',
  pdfAloudVoiceNumber: 'Voz {n} ({language})',
  pdfAloudClose: 'Cerrar la lectura',
  pdfAloudNoText: 'No hay texto para leer.',
  pdfAloudNoVoice:
    'No hay ninguna voz para este idioma ({language}). Descarga una en los ajustes del teléfono, en síntesis de voz.',
  pdfAloudNoEngine: 'Este teléfono no tiene síntesis de voz. Revisa los ajustes del teléfono.',
  pdfAloudRecording: 'No se puede leer en voz alta durante una grabación.',
  pdfAloudFailed: 'No se pudo leer en voz alta. Inténtalo de nuevo.',
} as const satisfies Record<keyof typeof zh, string>
