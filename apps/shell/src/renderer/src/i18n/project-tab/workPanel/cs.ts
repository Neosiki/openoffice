import type { en } from './en'

export const cs = {
  title: 'Zadávání práce',

  lineStarted:
    '{count, plural, one {Začal se psát # dokument} few {Začaly se psát # dokumenty} other {Začalo se psát # dokumentů}}.',
  lineMade: 'Vytvořeno: {name}.',
  lineMadeAsHwpx: 'Vytvořeno: {name}. Jako .hwp to nešlo, proto je to soubor .hwpx.',
  lineAsking:
    'K dokumentu „{name}“ {count, plural, one {je # otázka} few {jsou # otázky} other {je # otázek}}.',
  lineStopped:
    '{count, plural, one {Zastaven # dokument} few {Zastaveny # dokumenty} other {Zastaveno # dokumentů}}.',
  lineStoppedWhy:
    '{count, plural, one {Zastaven # dokument} few {Zastaveny # dokumenty} other {Zastaveno # dokumentů}}. Důvod: {why}.',
  lineAllMade:
    '{count, plural, one {Nový dokument je hotový.} few {Všechny # nové dokumenty jsou hotové.} other {Všech # nových dokumentů je hotových.}}',
  lineAnswerFailed: 'Závěrečnou odpověď se nepodařilo napsat.',
  lineGone: '{name} nelze najít. Soubor mohl být smazán, přejmenován nebo přesunut.',

  ruleTitle: 'Přidat to do pokynů?',
  ruleAddress: 'Obsahuje internetovou adresu. Zkontrolujte, že jste to tak chtěli.',
  ruleTake: 'Přidat',
  ruleDismiss: 'Nepřidávat',
  ruleTaken: 'Přidáno',
  ruleDismissed: 'Nepřidáno',

  ownTalkAi: 'Pro konverzaci je v tomto projektu nastaveno: {name}.',
  ownWriteAi: 'Pro psaní dokumentů je v tomto projektu nastaveno: {name}.',

  draftOffer: 'Navrhnout pomocí AI',
  draftOfferLead: 'Tento projekt zatím nemá pokyny. AI je může navrhnout podle vašich dokumentů.',
  draftTitle: 'Návrh pokynů',
  draftLead:
    'AI si přečte začátek vybraných dokumentů a navrhne věty o tom, jak v tomto projektu pracujete. Co se do pokynů přidá, vyberete potom.',
  draftPicked: 'Vybráno {count} (nejvýš {most})',
  draftMake: 'Vytvořit návrh',
  draftAbout: 'O jakou práci v tomto projektu jde?',
  draftAboutLead:
    'Není tu žádný dokument, který by AI mohla přečíst. Popište svou práci a návrh vznikne podle toho.',
  draftAboutHint: 'Například: každé jaro workshop, k němu pozvánka a zpráva',
  draftRunning:
    '{count, plural, one {Čte se # dokument} few {Čtou se # dokumenty} other {Čte se # dokumentů}} a hledají se vhodné věty…',
  draftRunningAbout: 'Podle vašeho popisu se píšou věty…',
  draftGoesOn: 'Pokračuje to, i když tuto obrazovku opustíte.',
  draftUnread: 'Vybrané dokumenty se nepodařilo přečíst',
  draftFilesGone: 'Vybrané dokumenty teď nelze přečíst. Vyberte jiné.',
  draftNoTools: 'Vybraný model AI neumí návrh vytvořit. Vyberte v Nastavení jinou AI.',
  draftOtherFiles: 'Vybrat jiné dokumenty',
  rulesTitle: 'Věty do pokynů',
  rulesLead:
    'Nalezeno {count, plural, one {v # dokumentu} few {ve # dokumentech} other {v # dokumentech}}. Vyberte, co se má přidat, a podle potřeby to upravte.',
  rulesLeadAbout:
    'Napsáno podle vašeho popisu. Vyberte, co se má přidat, a podle potřeby to upravte.',
  rulesNone: 'Nenašla se žádná věta, která by se hodila jako pokyn.',
  ruleFromMore: '{names} a další ({count})',
  ruleLeftOut: 'Nevybráno, protože obsahuje internetovou adresu',
  ruleHolds: 'Obsahuje internetovou adresu',
  ruleField: 'Věta',
  ruleInvalid: 'Napište jednu větu, nejvýš {most} znaků.',
  ruleOpen: 'Právě upravujete větu. Nejdřív úpravu dokončete, nebo zrušte.',
  rulesFoot: 'Věty můžete kdykoli změnit v Nastavení v části Pokyny.',
  rulesAdd: 'Přidat {count, plural, one {# větu} few {# věty} other {# vět}}',
  rulesAdded:
    'Do pokynů {count, plural, one {byla přidána # věta} few {byly přidány # věty} other {bylo přidáno # vět}}.',

  whenWriting: 'Při psaní dokumentů',
  ask: 'Před spuštěním zobrazit plán',
  askHint: 'Ukáže, jak je práce rozdělená, a čeká na [Spustit].',
  cap: 'Dokumenty psané současně',
  capHint: 'Automatické nastavení se řídí volnou pamětí počítače.',
  capAuto: 'Automaticky',
  capUpTo: 'Nejvýš {count}',
  awake: 'Neuspávat počítač během psaní',
  awakeHint: 'Obrazovka se přesto může vypnout.',
  notify: 'Upozornit, když je hotovo nebo když je potřeba odpověď',
  notifyHint: 'Jen když okno GenOffice není v popředí.',
  settingFailed: 'Změnu se nepodařilo uložit. Platí předchozí nastavení.',

  ais: 'Použitá AI',
  talkAi: 'Konverzace',
  talkAiHint: 'Rozděluje práci a odpovídá.',
  talkAiApp: 'AI vybraná v Nastavení',
  writeAi: 'Psaní dokumentů',
  writeAiHint: 'Píše dokumenty, které zadáte.',
  writeAiSame: 'Stejná jako pro konverzaci',
  aiCannotWrite: '{name} · neumí vytvářet dokumenty',
  writeAiNoTools: 'Tento model neumí vytvářet dokumenty. Vyberte jinou AI.',
  aiUnusable:
    'Tuto AI teď nelze použít. Připojte ji, nebo vyberte jinou. Sama od sebe se nikdy nevymění.',
  bothCompanies: 'Obsah dokumentů dostávají obě společnosti: {names}.',
  alwaysAsks: 'S {name} se plán zobrazí vždy a píše se jen jeden dokument najednou.',
} satisfies Record<keyof typeof en, string>
