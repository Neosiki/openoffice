import type { en } from './en'

export const cs = {
  title: 'Místa ke sjednocení',
  titleCount: 'Místa ke sjednocení: {count}',
  lead: 'Společný obsah se změnil a na těchto místech je ještě starý. Každý dokument si ponechá svůj způsob zápisu.',
  reading: 'Hledání míst ke sjednocení…',

  short: 'Jak to teď zkracovat místo „{short}“?',
  shortSave: 'Použít',

  tickDocument: 'Všechna jistá místa v {name}',
  places: '{count, plural, one {# místo} few {# místa} other {# míst}}',
  picked: '{picked} z {count}',
  openNote:
    'Tento dokument je otevřený. Sjednocením zmizí historie vracení změn a text rozepsaný v panelu AI.',
  openNoteNoAi: 'Tento dokument je otevřený. Sjednocením zmizí historie vracení změn.',
  tracked:
    'V tomto dokumentu je zapnuté sledování změn nebo v něm sledované změny zůstaly. Změny provedené aplikací se nesledují, proto není nic zaškrtnuté, dokud to nezaškrtnete sami.',
  becomes: 'se změní na',
  keep: 'Ponechat, jak je',
  released: 'Zaškrtnutí zrušeno, protože to nelze změnit spolu s vybraným místem.',

  near: 'Podobný text',
  nearLead:
    'Může to být starý obsah, ale není zapsaný způsobem, který aplikace zná. Aplikace ho nechává být.',
  nearMore: 'a ještě {count, plural, one {# místo} few {# místa} other {# míst}}',
  manual: 'K ruční úpravě',
  kept: 'Ponecháno, jak je: {count, plural, one {# místo} few {# místa} other {# míst}}',
  keptAgain: 'Znovu zobrazit',
  unread: 'Dokumenty, které se nepodařilo přečíst',
  references:
    'Starý obsah je i v {count, plural, one {# referenčním dokumentu} few {# referenčních dokumentech} other {# referenčních dokumentech}} (nemění se).',

  local: 'Hledá se a mění na tomto počítači. Limit AI se nespotřebovává.',
  localNoAi: 'Hledá se a mění na tomto počítači.',
  willKeep:
    '{count, plural, one {# jisté místo, u kterého jste zrušili zaškrtnutí, zůstane, jak je, a už se nebude} few {# jistá místa, u kterých jste zrušili zaškrtnutí, zůstanou, jak jsou, a už se nebudou} other {# jistých míst, u kterých jste zrušili zaškrtnutí, zůstane, jak jsou, a už se nebude}} počítat jako staré.',
  later: 'Později',
  align: 'Sjednotit {count, plural, one {# místo} few {# místa} other {# míst}}',
  aligning: 'Sjednocování…',

  busy: 'Jiné sjednocování ještě běží. Zkuste to za chvíli znovu.',
  stale:
    'Společný obsah se mezitím změnil, proto se místa vyhledala znovu. Zkontrolujte je a stiskněte tlačítko ještě jednou.',
  broken: 'Při sjednocování se něco pokazilo. Níže je, co teď zbývá.',

  done: 'Sjednoceno: {done}',
  doneSome: 'Sjednoceno: {done}, nesjednoceno: {failed}',
  changed: 'Sjednoceno: {count, plural, one {# místo} few {# místa} other {# míst}}',
  notAligned: 'Nesjednoceno',
  changedSince: 'Dokument se mezitím změnil, proto se jeho místa vyhledala znovu.',
  stuck:
    'Soubor je sjednocený, ale otevřená karta pořád ukazuje starý text. Zavřete ji a otevřete dokument znovu.',
  left: 'Pořád staré: {list}.',
  leftAt: '{where} ({count, plural, one {# místo} few {# místa} other {# míst}})',
  leftMore: 'ještě {count, plural, one {# místo} few {# místa} other {# míst}}',

  lookingAgain: 'Hledání toho, co zbývá…',
  lookFailed: 'Nepodařilo se vyhledat, co zbývá.',
  closing:
    'Sjednoceno {places, plural, one {# místo} few {# místa} other {# míst}} v {documents, plural, one {# dokumentu} few {# dokumentech} other {# dokumentech}} z těch, které vytváříte.',
  noneLeft: 'Ve způsobech zápisu, které aplikace zná, už žádný starý obsah není.',
  noneLeftHere:
    'V tomto dokumentu už ve způsobech zápisu, které aplikace zná, žádný starý obsah není.',
  noneLeftOf: '{names}: ve způsobech zápisu, které aplikace zná, už žádný starý obsah není.',
  notLooked: 'Výrazy jako „před dvěma týdny“ a text v obrázcích se nehledají.',
  remaining: 'Co zbývá: {list}.',
  remainingOld: '{count, plural, one {# staré místo} few {# stará místa} other {# starých míst}}',
  remainingCheck: '{count, plural, one {# místo} few {# místa} other {# míst}} k rozhodnutí',
  remainingNear:
    '{count, plural, one {# podobný text} few {# podobné texty} other {# podobných textů}}',
  remainingManual: '{count, plural, one {# místo} few {# místa} other {# míst}} k ruční úpravě',
  remainingKept: '{count, plural, one {# místo} few {# místa} other {# míst}} beze změny',
  remainingUnread:
    '{count, plural, one {# nepřečtený dokument} few {# nepřečtené dokumenty} other {# nepřečtených dokumentů}}',

  slideNumber: 'Snímek {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Hlavní text',
  areaTable: 'Tabulka',
  areaHeader: 'Záhlaví',
  areaFooter: 'Zápatí',
  areaFootnote: 'Poznámka pod čarou',
  areaEndnote: 'Vysvětlivka',
  areaTextbox: 'Textové pole',
  areaComment: 'Komentář',
  areaSlide: 'Snímek',
  areaNotes: 'Poznámky',
  areaMaster: 'Předloha snímků',
  areaChart: 'Graf',
  areaCell: 'Buňka',
  areaSheetHeader: 'Záhlaví nebo zápatí',
  areaSheetName: 'Název listu',
  areaFormula: 'Vzorec',
  areaField: 'Pole',
  areaTopic: 'Téma',
  areaTopicNote: 'Poznámka k tématu',
  areaCode: 'Kód',
  areaFileName: 'Název souboru',
  areaOther: 'Jiné místo',

  whyOtherYearWord: 'Předtím jsou slova jako „loni“, takže může jít o jiný rok.',
  whyOtherYearNearby: 'Ve stejném odstavci je uveden jiný rok.',
  whyTwoDigitYear: 'Rok má jen dvě číslice, takže to nemusí být datum.',
  whyNoWeekday: 'Vedle není den v týdnu, takže to nemusí být datum.',
  whyWrongWeekday: 'Den v týdnu vedle neodpovídá tomuto datu.',
  whyUnknownWeekday: 'Den v týdnu vedle nelze zapsat znovu. Zkontrolujte ho sami.',
  whyDayMonthOrder: 'Není jasné, které číslo je den a které měsíc.',
  whyNoMeridiem: 'Není jasné, zda jde o dopoledne, nebo odpoledne.',
  whyRange: 'Je to jedna strana rozsahu, který pak nemusí dávat smysl.',
  whyBareNumber: 'Je to číslo bez měny, takže to nemusí být částka.',
  whyInexact: 'Novou částku nelze v této jednotce zapsat přesně.',
  whyPartOfWord: 'Může to být část jiného slova.',
  whyNoShort: 'Nová hodnota nemá zkrácenou podobu, proto sem přijde celý text.',
  whySameAsOther: 'Shoduje se se současnou hodnotou: {names}.',
  whyTwoItems:
    'Tady se to mění jako „{name}“. Stejnou starou hodnotu mělo i „{names}“, proto lze vybrat jen jedno z nich.',
  whyRepeatedColumn:
    'V tomto sloupci se opakuje stejné datum, jako v účetní knize nebo rozpisu služeb.',
  whyNumberCell: 'S tímto číslem mohou počítat jiné buňky.',
  whyKeptBefore: 'Toto místo jste už dříve ponechali, jak je.',

  manualFormula: 'Je součástí vzorce.',
  manualSheetName: 'Je to název listu.',
  manualAutoDate: 'Je to datum, které program doplňuje sám.',
  manualField: 'Je součástí pole.',
  manualChartData: 'Pochází z dat grafu.',
  manualCode: 'Je v kódu nebo v části stránky, která se nezobrazuje.',
  manualEncoding: 'Soubor není uložen v UTF-8.',
  manualFormat: 'Soubory v tomto formátu aplikace nemění.',
  manualFileName: 'Je v názvu souboru.',
} satisfies Record<keyof typeof en, string>
