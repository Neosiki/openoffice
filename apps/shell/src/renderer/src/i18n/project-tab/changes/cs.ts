import type { en } from './en'

export const cs = {
  title: 'Změněná místa v {name}',
  titleCount: 'Změněná místa v {name}: {count}',
  lead: 'Aplikace si nechala kopii z doby před každým sjednocením, takže se můžete vrátit i po zavření dokumentu. Tlačítko „Zkontrolováno“ kopie odstraní. Po 30 dnech se odstraní tak jako tak.',
  reading: 'Načítání změněných míst…',
  none: 'Nejsou žádná změněná místa ke kontrole.',
  changedTo: 'změněno na',

  revertNote: 'Hodnota ve společném obsahu zůstane.',
  openNote:
    'Tento dokument je otevřený. Otevře se znovu a zmizí historie vracení změn i text rozepsaný v panelu AI.',
  openNoteNoAi: 'Tento dokument je otevřený. Otevře se znovu a zmizí historie vracení změn.',
  revert: 'Vrátit před sjednocení',
  ask: 'Ztratí se i to, co jste upravili potom.',
  askNo: 'Zrušit',
  reverted: 'Dokument je zase jako před sjednocením.',
  revertedAt: 'Vráceno: {when}.',
  undo: 'Znovu sjednotit',
  undone: 'Dokument je znovu sjednocený.',
  stuck:
    'Soubor je změněný, ale otevřená karta pořád ukazuje starý text. Zavřete ji a otevřete dokument znovu.',

  gone: 'Soubor nebyl nalezen. Možná byl přejmenován. Můžete si uložit kopii z doby před posledním sjednocením.',
  exportCopy: 'Uložit kopii jako…',
  exportFailed: 'Tam se uložit nepodařilo. Zvolte jiný název, ne název otevřeného souboru.',

  notReverted: 'Vrátit se nepodařilo.',
  notUndone: 'Znovu sjednotit se nepodařilo.',
  whyPassword: 'Dokument má heslo, proto se nelze vrátit.',
  whyNoCopy: 'Kopii se nepodařilo přečíst nebo vytvořit.',
  whyChangedSince: 'Dokument byl mezitím uložen. Podívejte se na něj a zkuste to znovu.',
  nothing: 'Už není co vracet.',

  confirm: 'Zkontrolováno',
} satisfies Record<keyof typeof en, string>
