import type { zh } from './zh'

export const en = {
  pdfAloudMenu: 'Read aloud',
  pdfAloudPrevious: 'Previous sentence',
  pdfAloudNext: 'Next sentence',
  pdfAloudPlay: 'Read',
  pdfAloudPause: 'Pause',
  pdfAloudVoice: 'Voice',
  pdfAloudVoiceNumber: '{language} voice {n}',
  pdfAloudClose: 'Close read aloud',
  pdfAloudNoText: 'There is no text to read.',
  pdfAloudNoVoice:
    'There is no {language} voice to read with. Download one in your phone settings under text-to-speech.',
  pdfAloudNoEngine:
    'This phone has nothing to read text with. Check text-to-speech in your phone settings.',
  pdfAloudRecording: 'Reading aloud is not possible while recording.',
  pdfAloudFailed: 'Could not read aloud. Please try again.',
} as const satisfies Record<keyof typeof zh, string>
