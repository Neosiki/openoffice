import type { en } from './en'

export const cs = {
  toEdit: 'Dokumenty ke změně: {count}',
  toEditLead:
    'Kopie z doby před změnou zůstane. Pak můžete každý dokument zkontrolovat a vrátit se zpět.',
  noneToEdit: 'Nezbývá žádný dokument ke změně.',
  copiedFrom: 'Upravená kopie souboru {name}. Formátování, tabulky a obrázky zůstanou, jak jsou',
  copyLead:
    'Kopírovaný dokument se nezmění. Když podklady o starší pasáži nic neříkají, AI se zeptá, místo aby ji nechala.',
  way: 'Způsob vytvoření',
  wayCopy: 'Upravit kopii',
  wayNew: 'Napsat znovu',
  cannot: 'Dokumenty, které se nezmění: {count}',
  cannotLead: 'Dejte to v dokumentu do pořádku a pak to zadejte znovu.',
  cannotCopy: 'Kopii nelze upravit. {why}',
  moveUp: 'Přesunout k dokumentům, které vytváříte',
  notMoved: 'Dokument se nepodařilo přesunout. Zkuste to znovu.',
  planChanged:
    'Nic se nespustilo, protože některý dokument už nelze změnit. Podívejte se níže na důvod a spusťte to znovu.',
  planEmpty: 'Čeká plán, ve kterém není žádný dokument ke spuštění.',
  askAlways: 'Před změnou dokumentů, které už máte, se plán vždy zobrazí.',
  orderEdit: 'Pořadí změn',
  orderBoth: 'Pořadí psaní a změn',
  turnHint: 'Dokončí jeden dokument a pak přejde na další.',
  oneAtATime: 'Toto připojení pracuje vždy jen na jednom dokumentu.',

  runsTurn: 'Dokumenty se mění postupně.',
  runsTogether: 'Dokumenty se mění současně.',
  runsOne: 'Jeden se právě mění.',
  runsTurnBoth: 'Dokumenty se píšou a mění postupně.',
  runsTogetherBoth: 'Dokumenty se píšou a mění současně.',
  held: '{count, plural, one {# dokument čeká} few {# dokumenty čekají} other {# dokumentů čeká}}.',
  doneStay: 'Hotové dokumenty zůstávají.',

  editing: 'AI ho mění',
  stepThinking: 'Připravuje se',
  stepWriting: 'Mění se dokument',
  stepBuilding: 'Změny se vkládají do dokumentu',
  stopPerson: 'Zastaveno během změn',
  stopClosed: 'Aplikace se během změn zavřela',
  stopNoDocument: 'AI skončila, aniž by dokument změnila',

  startUnsaved: 'Obsahuje neuložené změny. Začne, až ho uložíte',
  startHeld: 'Má ho otevřený Word nebo jiný program. Začne, až se tam zavře',
  startDetached: 'Je otevřený v samostatném okně. Začne, až toto okno zavřete',
  startAiBusy: 'Na kartě tohoto dokumentu odpovídá AI. Začne, až skončí',
  startRecovery: 'Je tu obsah k obnovení. Začne, až dokument otevřete a rozhodnete se',
  startSameDocument: 'Začne, až skončí jiná práce na tomto dokumentu',
  putUnsaved: 'Změny jsou hotové. Vloží se, až dokument uložíte',
  putHeld: 'Změny jsou hotové. Vloží se, až Word nebo jiný program dokument zavře',
  putDetached: 'Změny jsou hotové. Vloží se, až zavřete samostatné okno',
  putAiBusy: 'Změny jsou hotové. Vloží se, až AI na jeho kartě doodpovídá',
  putRecovery: 'Změny jsou hotové. Vloží se, až dokument otevřete a rozhodnete o obsahu k obnovení',
  putSameDocument: 'Změny jsou hotové. Vloží se, až skončí jiná práce na tomto dokumentu',

  nothingToChange: 'Nebylo co měnit',
  leftAsYours: 'Místa, která jste upravili sami a zůstala beze změny: {count}',
  leftPlaces: 'Nevložená místa: {count}',
  madeCopied: 'Vytvořeno z kopie souboru {name}',

  referenceLead: 'Sjednocení je nikdy nemění. AI je změní, až když v plánu stisknete [Spustit].',
  sourceChanged: 'Soubor {name} se od té doby změnil',
  sourcesChanged: 'Podklady, které se od té doby změnily: {count}',
  keepAsIs: 'Ponechat, jak je',
  reflect: 'Aktualizovat',

  byAi: 'Změnila AI: {summary}',
  revertNote: 'Do stavu před změnou se vrátí jen tento dokument. Ostatní zůstanou, jak jsou.',
  added: 'přidáno:',
  removed: 'odstraněno:',
  emptyRow: 'Přidán prázdný řádek',
  left: 'Nevloženo',
  leftOf: 'Nevloženo: {summary}',
  leftTitle: 'Nevložená místa v {name}: {count}',
  leftNow: 'Teď:',
  leftWanted: 'Text od AI:',
  leftRemove: 'AI chtěla tento text odstranit.',
  take: 'Použít text od AI',
  takeRemove: 'Odstranit tento text',
  copy: 'Kopírovat text',
  copied: 'Text je zkopírovaný.',
  notCopied: 'Text se nepodařilo zkopírovat.',
  leftNote:
    'Tato místa jste mezitím sami upravili a uložili, proto zůstávají, jak jste je napsali. Tlačítko „Zkontrolováno“ vyprázdní i tento seznam.',
  leftByHand: 'Když aplikace nenajde pro text místo, zkopírujte ho a vložte sami.',
  taken: 'Text od AI je teď v dokumentu.',
  takenRemove: 'Text je odstraněný.',
  notTaken: 'Změnit se to nepodařilo.',
  readsAnew:
    'Text na tomto místě se mezitím změnil, proto se nic nevložilo. Seznam ukazuje, jak zní teď.',
  nothingToTake: 'Už tu není co vložit.',

  lineStarted:
    '{count, plural, one {Začal se měnit # dokument} few {Začaly se měnit # dokumenty} other {Začalo se měnit # dokumentů}}.',
  lineStartedBoth:
    'Začala práce na {count, plural, one {# dokumentu} few {# dokumentech} other {# dokumentech}}.',
  lineAll:
    '{count, plural, one {Dokument je změněný.} few {Všechny # dokumenty jsou změněné.} other {Všech # dokumentů je změněných.}}',
  lineAllBoth:
    '{count, plural, one {Dokument je hotový.} few {Všechny # dokumenty jsou hotové.} other {Všech # dokumentů je hotových.}}',
  lineChanged: 'Změněná místa v {name}: {count}.',
  lineLeft: 'Místa v {name}, která jste upravili sami a zůstala beze změny: {count}.',
  lineLeftToo: 'Místa, která jste upravili sami a zůstala beze změny: {count}.',
  lineNothing: 'V dokumentu „{name}“ nebylo co měnit.',
  lineUnsaved: 'V dokumentu „{name}“ jsou neuložené změny. AI čeká, až je uložíte.',
  lineHeld: 'Dokument „{name}“ má otevřený jiný program. AI čeká, až se zavře.',
  lineDetached: 'Dokument „{name}“ je otevřený v samostatném okně. AI čeká, až se toto okno zavře.',
  lineAiBusy: 'Na kartě dokumentu „{name}“ právě odpovídá AI. Tato práce čeká, až skončí.',
  lineRecovery:
    'V dokumentu „{name}“ je obsah k obnovení. Otevřete ho a rozhodněte, co s ním, a AI bude pokračovat.',
  lineSameDocument: 'Dokument „{name}“ čeká, až skončí jiná práce na stejném dokumentu.',

  tabChanging:
    'AI mění tento dokument. Můžete psát dál. Pokud něco není uložené, změny počkají, až dokument uložíte.',
  tabReady: 'Změny od AI jsou hotové. Vloží se, až dokument uložíte.',
  tabChanged:
    'AI změnila {count, plural, one {# místo} few {# místa} other {# míst}} a otevřela dokument znovu. Historie vracení změn zmizela, ale tady se můžete vrátit zpět.',
  tabNoneChanged:
    'Místa, která zůstala, jak jste je sami napsali: {count}. Nic dalšího se nezměnilo.',
  tabCheck: 'Zobrazit změněná místa',
  tabCheckLeft: 'Zobrazit tato místa',
  tabLine: 'Dokument, který mění AI',
} satisfies Record<keyof typeof en, string>
