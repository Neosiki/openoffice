import type { zh } from './zh'

export const cs = {
  pdfWordsTurn: 'Převést na text',
  pdfWordsToText: 'Na text',
  pdfWordsCorrect: 'Chybná písmena tu můžete opravit.',
  pdfWordsNothing: 'Písmo se nepodařilo přečíst. Text můžete napsat sami.',
  pdfWordsBox: 'Převést na textové pole',
  pdfWordsCopy: 'Kopírovat jen text',
  pdfWordsCopied: 'Text zkopírován',
  pdfWordsCopyFailed: 'Text se nepodařilo zkopírovat',
  pdfWordsReading: 'Čtení rukopisu',
  pdfWordsReadFailed: 'Rukopis se nepodařilo přečíst. Zkuste to znovu.',
  pdfWordsTitle: 'Rozpoznávání rukopisu',
  pdfWordsAbout:
    'K převodu rukopisu na text nebo k jeho hledání je potřeba jednou stáhnout rozpoznávací data (asi 20 MB). Potom to funguje bez internetu.',
  pdfWordsStays: 'Co napíšete, se čte jen v tomto zařízení a nikam se neposílá.',
  pdfWordsMlKit:
    'V systému Android odesílá Google ML Kit společnosti Google údaje o používání, například informace o zařízení, verzi aplikace a kódy chyb.',
  pdfWordsWifi: 'Stahovat jen přes Wi‑Fi',
  pdfWordsGet: 'Stáhnout',
  pdfWordsGetting: 'Stahování rozpoznávacích dat',
  pdfWordsGettingOn: 'Stahování pokračuje, i když toto zavřete.',
  pdfWordsReady: 'Data pro rozpoznávání rukopisu jsou stažená',
  pdfWordsOffline: 'Není připojení k internetu. Připojte se a stáhněte znovu.',
  pdfWordsNoWifi: 'Není Wi‑Fi. Připojte se k Wi‑Fi nebo vypněte přepínač výše a stáhněte znovu.',
  pdfWordsNoSpace: 'Nedostatek místa. Uvolněte místo a stáhněte znovu.',
  pdfWordsNotHere: 'Toto zařízení neumí číst rukopis.',
  pdfWordsFailed: 'Rozpoznávací data se nepodařilo stáhnout. Zkuste to za chvíli znovu.',
  pdfWordsFind: 'Hledat i v rukopisu',
  pdfWordsFindClose: 'Nenabízet hledání v rukopisu',
  pdfWordsHit: 'Rukopis',
} as const satisfies Record<keyof typeof zh, string>
