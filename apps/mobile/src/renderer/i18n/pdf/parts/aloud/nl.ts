import type { zh } from './zh'

export const nl = {
  pdfAloudMenu: 'Voorlezen',
  pdfAloudPrevious: 'Vorige zin',
  pdfAloudNext: 'Volgende zin',
  pdfAloudPlay: 'Voorlezen',
  pdfAloudPause: 'Pauzeren',
  pdfAloudVoice: 'Stem',
  pdfAloudVoiceNumber: 'Stem {n} ({language})',
  pdfAloudClose: 'Voorlezen sluiten',
  pdfAloudNoText: 'Er is geen tekst om voor te lezen.',
  pdfAloudNoVoice:
    'Er is geen stem voor deze taal ({language}). Download er een in de telefooninstellingen bij tekst-naar-spraak.',
  pdfAloudNoEngine:
    'Deze telefoon heeft geen tekst-naar-spraak. Controleer de telefooninstellingen.',
  pdfAloudRecording: 'Voorlezen kan niet tijdens een opname.',
  pdfAloudFailed: 'Voorlezen is mislukt. Probeer het opnieuw.',
} as const satisfies Record<keyof typeof zh, string>
