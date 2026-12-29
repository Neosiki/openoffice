import type { zh } from './zh'

export const fr = {
  pdfAloudMenu: 'Lire à voix haute',
  pdfAloudPrevious: 'Phrase précédente',
  pdfAloudNext: 'Phrase suivante',
  pdfAloudPlay: 'Lire',
  pdfAloudPause: 'Pause',
  pdfAloudVoice: 'Voix',
  pdfAloudVoiceNumber: 'Voix {n} ({language})',
  pdfAloudClose: 'Fermer la lecture',
  pdfAloudNoText: 'Il n’y a pas de texte à lire.',
  pdfAloudNoVoice:
    'Aucune voix pour cette langue ({language}). Téléchargez-en une dans les réglages du téléphone, à la synthèse vocale.',
  pdfAloudNoEngine: 'Ce téléphone n’a pas de synthèse vocale. Vérifiez les réglages du téléphone.',
  pdfAloudRecording: 'La lecture n’est pas possible pendant un enregistrement.',
  pdfAloudFailed: 'La lecture a échoué. Réessayez.',
} as const satisfies Record<keyof typeof zh, string>
