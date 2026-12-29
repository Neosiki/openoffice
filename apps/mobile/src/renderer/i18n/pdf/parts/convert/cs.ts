import type { zh } from './zh'

export const cs = {
  pdfConvertMenu: 'Převést do Wordu, Excelu nebo obrázků',
  pdfConvertTitle: 'Převést do jiného formátu',
  pdfConvertFormat: 'Formát',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Obrázek',
  pdfConvertText: 'Text',
  pdfConvertPages: 'Stránky',
  pdfConvertAllPages: 'Všechny',
  pdfConvertThisPage: 'Tato stránka',
  pdfConvertSomePages: 'Vybrat',
  pdfConvertNote:
    'Převod probíhá v tomto zařízení a nic se neodesílá. Originál zůstane beze změny a vytvoří se nový soubor. Složité stránky mohou vypadat jinak.',
  pdfConvertMarks:
    'Rukopis, zvýraznění, textová pole, vložené obrázky apod. se na stránky převedené jako text nepřenesou. Chcete-li je zachovat, převeďte na obrázky.',
  pdfConvertTape: 'Text zakrytý páskou je v novém souboru čitelný.',
  pdfConvertMemos: 'Obsah poznámek se do nového souboru nepřenese.',
  pdfConvertMakeWord: 'Vytvořit soubor Word',
  pdfConvertMakeExcel: 'Vytvořit soubor Excel',
  pdfConvertMakePicture: 'Vytvořit obrázek',
  pdfConvertMakeText: 'Vytvořit textový soubor',
  pdfConvertNoText: 'Tyto stránky jsou skeny bez textu. Nejprve rozpoznejte text a pak převeďte.',
  pdfConvertDenied: 'Tento dokument nepovoluje kopírování obsahu, proto jej nelze převést.',
  pdfConvertAsPictures: 'Stránky vložené jako obrázky, protože text nešlo přenést: {pages}',
  pdfConvertLeftOut: 'Stránky, které se nepodařilo převést: {pages}',
  pdfConvertNoPassword: 'Nový soubor nemá heslo.',
} as const satisfies Record<keyof typeof zh, string>
