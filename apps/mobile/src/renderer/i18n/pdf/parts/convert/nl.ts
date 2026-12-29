import type { zh } from './zh'

export const nl = {
  pdfConvertMenu: 'Omzetten naar Word, Excel of afbeeldingen',
  pdfConvertTitle: 'Omzetten naar een ander formaat',
  pdfConvertFormat: 'Formaat',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Afbeelding',
  pdfConvertText: 'Tekst',
  pdfConvertPages: 'Pagina’s',
  pdfConvertAllPages: 'Alle',
  pdfConvertThisPage: 'Deze pagina',
  pdfConvertSomePages: 'Kiezen',
  pdfConvertNote:
    'Het omzetten gebeurt op dit apparaat en er wordt niets verstuurd. Het origineel blijft ongewijzigd en er komt een nieuw bestand. Complexe pagina’s kunnen er anders uitzien.',
  pdfConvertMarks:
    'Handschrift, markeringen, tekstvakken, toegevoegde afbeeldingen en dergelijke ontbreken op pagina’s die als tekst worden overgenomen. Zet om naar afbeeldingen om ze te behouden.',
  pdfConvertTape: 'Tekst onder tape is leesbaar in het nieuwe bestand.',
  pdfConvertMemos: 'De inhoud van notities staat niet in het nieuwe bestand.',
  pdfConvertMakeWord: 'Word-bestand maken',
  pdfConvertMakeExcel: 'Excel-bestand maken',
  pdfConvertMakePicture: 'Afbeelding maken',
  pdfConvertMakeText: 'Tekstbestand maken',
  pdfConvertNoText:
    'Deze pagina’s zijn scans zonder tekst. Laat eerst de tekst herkennen en zet ze daarna om.',
  pdfConvertDenied:
    'De inhoud van dit document mag niet worden gekopieerd, dus het kan niet worden omgezet.',
  pdfConvertAsPictures:
    'Pagina’s die als afbeelding zijn opgenomen omdat de tekst niet kon worden overgenomen: {pages}',
  pdfConvertLeftOut: 'Pagina’s die niet konden worden omgezet: {pages}',
  pdfConvertNoPassword: 'Het nieuwe bestand heeft geen wachtwoord.',
} as const satisfies Record<keyof typeof zh, string>
