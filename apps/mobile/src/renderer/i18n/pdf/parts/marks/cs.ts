import type { zh } from './zh'

export const cs = {
  pdfMarksTitle: 'Obsah a záložky',
  pdfMarksPages: 'Stránky',
  pdfMarksContents: 'Obsah',
  pdfMarksBookmarks: 'Záložky',
  pdfMarksToggle: 'Záložka na této stránce',
  pdfMarksAdd: 'Přidat záložku sem',
  pdfMarksNone: 'Zatím žádné záložky',
  pdfMarksReading: 'Načítání záložek…',
  pdfMarksReadFailed: 'Záložky tohoto souboru se nepodařilo načíst',
  pdfMarksName: 'Název',
  pdfMarksMore: 'Další možnosti pro {title}',
  pdfMarksEdit: 'Upravit obsah',
  pdfMarksAddHere: 'Přidat tuto stránku do obsahu',
  pdfMarksPointHere: 'Odkázat na tuto stránku',
  pdfMarksDeeper: 'O úroveň níž',
  pdfMarksHigher: 'O úroveň výš',
  pdfMarksInsertBelow: 'Vložit pod',
  pdfMarksMove: 'Přesunout {title}',
  pdfMarksFixed:
    'Tento obsah nelze upravit: některé položky otevírají webovou adresu nebo provádějí jinou akci',
} as const satisfies Record<keyof typeof zh, string>
