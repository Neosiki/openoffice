import type { zh } from './zh'

export const it = {
  pdfConvertMenu: 'Converti in Word, Excel o immagini',
  pdfConvertTitle: 'Converti in un altro formato',
  pdfConvertFormat: 'Formato',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Immagine',
  pdfConvertText: 'Testo',
  pdfConvertPages: 'Pagine',
  pdfConvertAllPages: 'Tutte',
  pdfConvertThisPage: 'Questa pagina',
  pdfConvertSomePages: 'Scegli',
  pdfConvertNote:
    'La conversione avviene su questo dispositivo e nulla viene inviato. L’originale resta invariato e viene creato un nuovo file. Le pagine complesse possono apparire diverse.',
  pdfConvertMarks:
    'Scrittura, evidenziazioni, caselle di testo, immagini aggiunte e simili non compaiono nelle pagine riportate come testo. Per conservarli, converti in immagini.',
  pdfConvertTape: 'Il testo coperto dal nastro è leggibile nel nuovo file.',
  pdfConvertMemos: 'Il contenuto delle note non è incluso nel nuovo file.',
  pdfConvertMakeWord: 'Crea file Word',
  pdfConvertMakeExcel: 'Crea file Excel',
  pdfConvertMakePicture: 'Crea file immagine',
  pdfConvertMakeText: 'Crea file di testo',
  pdfConvertNoText:
    'Queste pagine sono scansioni senza testo. Riconosci prima il testo, poi converti.',
  pdfConvertDenied:
    'Questo documento non consente di copiare il contenuto, quindi non può essere convertito.',
  pdfConvertAsPictures: 'Pagine inserite come immagini perché il testo non è trasferibile: {pages}',
  pdfConvertLeftOut: 'Pagine che non è stato possibile convertire: {pages}',
  pdfConvertNoPassword: 'Il nuovo file non ha password.',
} as const satisfies Record<keyof typeof zh, string>
