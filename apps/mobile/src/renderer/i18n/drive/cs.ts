import type { zh } from './zh'

export const cs = {
  driveTitle: 'Disk Google',
  drivePick: 'Vybrat z Disku Google',
  driveSearch: 'Hledat ve vybraných souborech',
  driveEmpty: 'Zatím žádné soubory. Klikněte na „Vybrat z Disku Google“ a nějaké vyberte.',
  driveNoMatches: 'Žádné odpovídající soubory.',
  driveLoadMore: 'Zobrazit další',
  driveGoogle: 'Formát Google',
  driveReadOnly: 'Jen ke čtení',
  driveUnsupported: 'Tato aplikace takový soubor otevřít neumí.',
  driveErrNotConnected: 'Disk Google je odpojen. Připojte ho znovu v Nastavení.',
  driveErrNotFound: 'Soubor nebyl nalezen. Byl smazán, nebo ho tento účet nevidí.',
  driveErrForbidden: 'Tento účet nesmí stáhnout tento soubor.',
  driveErrTooLarge: 'Soubor je příliš velký na otevření.',
  driveErrRateLimit: 'Google na chvíli zdržuje požadavky. Zkuste to za chvíli.',
  driveErrNetwork: 'Disk Google není dostupný. Zkontrolujte připojení k internetu.',
  driveFailDenied: 'Připojení se nezdařilo, protože ho Google nepovolil.',
  driveFailScope:
    'Připojení se nezdařilo, protože přístup k Disku nebyl zaškrtnut. Připojte se znovu a zaškrtněte položku Disku.',
  driveFailTraining: 'Nejdřív zaškrtněte položku o trénování modelů výše.',
  driveConnect: 'Připojit Disk Google',
  driveDisconnect: 'Odpojit',
  driveExpired:
    'Google ukončil připojení: přístup byl odebrán nebo přihlášení vypršelo. Připojte se znovu.',
  driveAiAccess: 'Nechat AI vyhledávat a číst soubory na Disku',
  driveTrainingTitle: 'Než použijete soubory z Disku s AI',
  driveTrainingAck: 'V účtech AI, které používám se soubory z Disku, je trénování modelů vypnuté',
  driveAskChanged: 'Soubor „{name}“ byl po otevření změněn na Disku Google.',
  driveAskReadOnly: 'Soubor „{name}“ na Disku Google nemůžete upravovat.',
  driveAskGone: 'Soubor „{name}“ už na Disku Google není, nebo ho tento účet nevidí.',
  driveOverwrite: 'Přepsat na Disku',
  driveCopy: 'Uložit kopii na Disk',
  driveCopySuffix: 'kopie',
  driveSavedOffice:
    '„{name}“ je dokument Google, proto zůstal beze změny. Vaše změny se uložily na Disk Google jako „{copyName}“.',
  driveSavedCopy: 'Vaše změny se uložily na Disk Google jako „{copyName}“.',
  driveFreeAi:
    'Soubory z Disku se bezplatnému připojení AI nedávají, protože na nich může trénovat. Nejdřív vyberte jinou AI',
  driveSolarFree:
    'Dokud je zapnutý souhlas s využitím dat pro Solar Free, soubory z Disku Google se mu neposílají. Vypněte souhlas v Nastavení → AI, nebo zvolte jinou AI',
  driveOffHint: 'Připojte a otevírejte a ukládejte vybrané soubory',
  driveNote: 'Zobrazují se tu jen soubory vybrané v okně Googlu. Po uložení se vrátí na Disk.',
  driveSaveOffice: 'uloží se jako soubor Office',
  driveWaiting: 'čeká na nahrání',
  driveKeptHere: 'uloženo jen v tomto zařízení',
  driveAdded: 'Soubory přidané do seznamu: {count}',
  driveErrDisk: 'Soubor se do tohoto zařízení nepodařilo uložit.',
  driveNoPlay: 'V tomto zařízení nejsou Služby Google Play, takže se nelze připojit.',
  driveDesc:
    'Otevírejte a upravujte soubory vybrané na Disku; po uložení se vrátí na Disk. Aplikace vidí jen vybrané soubory.',
  driveTrainingBody:
    'Google nedovoluje posílat soubory z Disku do AI, která na nich učí své modely. U osobního tarifu ChatGPT vypněte učení v Nastavení → Správa dat → „Vylepšit model pro všechny“. AI používaná s klíčem API se ve výchozím stavu neučí. Bezplatná AI soubory z Disku nikdy nedostane.',
  driveAiAccessDesc:
    'Čte jen soubory vybrané zde a přečtené jde do AI, kterou používáte. Nemůže je měnit ani mazat.',
  driveConnection: 'Připojení',
  driveDisconnectNote:
    'Odpojí se jen toto zařízení; ostatní zůstanou připojená. Chcete-li aplikaci přístup zcela odebrat, odstraňte ji v propojeních třetích stran v účtu Google.',
  driveCopies: 'Kopie v tomto zařízení',
  driveCopiesHint: 'Dosud nenahrané dokumenty zůstanou',
  driveClear: 'Vymazat',
  driveChangedTitle: 'Soubor na Disku se změnil',
  driveAskDetail: 'Změny jsou uložené v tomto zařízení. Co udělat na Disku?',
  driveKeep: 'Ponechat jen v tomto zařízení',
  driveUploadFailed:
    '„{name}“ se nepodařilo nahrát na Disk Google. Změny jsou uložené v tomto zařízení a aplikace to zkusí znovu.',
  driveHelp1:
    'Otevřete Nastavení → Disk Google a klepněte na [Připojit Disk Google]. Nejdřív potvrďte položku o učení AI.',
  driveHelp2:
    'Na kartě složek otevřete Disk Google a klepněte na [Vybrat z Disku Google]: otevře se okno Googlu. Aplikace vidí jen soubory vybrané tam a ty pak zůstanou v seznamu.',
  driveHelp3:
    'Uložením se změní i soubor na Disku. Bez internetu zůstane uložený v tomto zařízení a aplikace ho nahraje později. Pokud se soubor na Disku po otevření změnil, aplikace se před přepsáním zeptá.',
  driveHelp4:
    'Soubory Dokumentů, Tabulek a Prezentací Google se otevřou jako soubory Office. Po uložení zůstane originál beze změny a na Disku vznikne nový soubor Office.',
} satisfies Record<keyof typeof zh, string>
