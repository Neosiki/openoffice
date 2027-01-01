import type { zh } from './zh'

export const cs = {
  title: 'Používat GenOffice z jiných programů AI',
  who: 'Zde jiné programy AI používají GenOffice.',
  desc: 'Programy AI jako Claude Desktop, Claude Code a Codex vytvářejí, čtou a upravují dokumenty pomocí GenOffice. Tlačítko [Připojit] přidá GenOffice do souboru nastavení daného programu.',
  empty:
    'Na tomto počítači nebyl nalezen žádný program AI. Nainstalujte ho, jednou spusťte a otevřete tuto stránku znovu, nebo použijte „Nastavit ručně“ níže.',
  stateConnected: 'Připojeno',
  stateNotConnected: 'Nepřipojeno',
  stateUpdate: 'Připojeno · je k dispozici aktualizace',
  stateOccupied: 'Jiný program používá stejný název (ieumoffice)',
  stateManual: 'Aplikace nemůže tento soubor nastavení upravit; přidejte záznam sami',
  connect: 'Připojit',
  disconnect: 'Odpojit',
  update: 'Aktualizovat',
  replace: 'Nahradit',
  copySnippet: 'Kopírovat záznam',
  confirmConnect: 'Přidá záznam GenOffice do {path}.',
  confirmConnectSkill: 'Přidá záznam GenOffice do {path} a nainstaluje skill do {skills}.',
  confirmReplace:
    'Tento název nyní spouští {command}. Po nahrazení bude záznam spouštět GenOffice.',
  confirmDisconnect: 'Odebere záznam GenOffice z {path}. Skill zůstane.',
  doneRestart:
    'Připojeno. Úplně ukončete {app} a znovu ho otevřete, pak uvidíte nástroje GenOffice.',
  doneNewChat:
    'Připojeno. Otevřete v {app} nový chat (nebo nové okno), pak uvidíte nástroje GenOffice.',
  doneRemoved: 'GenOffice byl z {app} odebrán.',
  failed: 'Změnu se nepodařilo provést: {error}',
  checkTitle: 'Zkontrolovat připojení',
  checkDesc: 'Jednou spustí server GenOffice stejně jako program AI a ověří, zda odpovídá.',
  checkRun: 'Zkontrolovat',
  checkRunning: 'Kontrola…',
  checkOk: 'Server GenOffice odpovídá · nástrojů: {n}',
  checkTimeout:
    'Do 30 sekund nepřišla odpověď. Pokud je počítač vytížený, zkuste to za chvíli znovu.',
  checkFailed: 'Server se nepodařilo spustit: {detail}',
  tryTitle: 'Co zkusit nejdřív',
  tryDesc: 'Otevřete v připojeném programu nový chat a napište například:',
  guideLink: 'Zobrazit návod pro jednotlivé programy',
  manualToggle: 'Nastavit ručně',
  manualDesc: 'Pro program, který není v seznamu, nebo když chcete nastavení zadat sami.',
  manualSkillTitle: 'Nainstalovat jen skill',
  manualMcpTitle: 'Kopírovat nastavení MCP',
} satisfies Record<keyof typeof zh, string>
