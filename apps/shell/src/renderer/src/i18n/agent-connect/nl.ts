import type { zh } from './zh'

export const nl = {
  title: 'GenOffice gebruiken vanuit andere AI-programma’s',
  who: 'Hier gebruiken andere AI-programma’s GenOffice.',
  desc: 'AI-programma’s zoals Claude Desktop, Claude Code en Codex maken, lezen en bewerken documenten met GenOffice. [Verbinden] voegt GenOffice toe aan het instellingenbestand van dat programma.',
  empty:
    'Er is geen AI-programma gevonden op deze pc. Installeer er een, start het één keer en open deze pagina opnieuw, of gebruik ‘Handmatig instellen’ hieronder.',
  stateConnected: 'Verbonden',
  stateNotConnected: 'Niet verbonden',
  stateUpdate: 'Verbonden · update beschikbaar',
  stateOccupied: 'Een ander programma gebruikt dezelfde naam (ieumoffice)',
  stateManual: 'De app kan dit instellingenbestand niet aanpassen; voeg het item zelf toe',
  connect: 'Verbinden',
  disconnect: 'Verbinding verbreken',
  update: 'Bijwerken',
  replace: 'Vervangen',
  copySnippet: 'Item kopiëren',
  confirmConnect: 'Voegt een item voor GenOffice toe aan {path}.',
  confirmConnectSkill:
    'Voegt een item voor GenOffice toe aan {path} en installeert de skill in {skills}.',
  confirmReplace: 'Deze naam start nu {command}. Na het vervangen start het item GenOffice.',
  confirmDisconnect: 'Verwijdert het item voor GenOffice uit {path}. De skill blijft staan.',
  doneRestart:
    'Verbonden. Sluit {app} helemaal af en open het opnieuw om de hulpmiddelen van GenOffice te zien.',
  doneNewChat:
    'Verbonden. Open een nieuwe chat (of een nieuw venster) in {app} om de hulpmiddelen van GenOffice te zien.',
  doneRemoved: 'GenOffice is verwijderd uit {app}.',
  failed: 'Wijzigen is niet gelukt: {error}',
  checkTitle: 'Verbinding controleren',
  checkDesc:
    'Start de server van GenOffice één keer, zoals een AI-programma dat doet, om te zien of hij antwoordt.',
  checkRun: 'Controleren',
  checkRunning: 'Controleren…',
  checkOk: 'De server van GenOffice antwoordt · {n} hulpmiddelen',
  checkTimeout:
    'Binnen 30 seconden kwam er geen antwoord. Is de pc druk bezig, probeer het dan zo opnieuw.',
  checkFailed: 'De server is niet gestart: {detail}',
  tryTitle: 'Om mee te beginnen',
  tryDesc: 'Open een nieuwe chat in een verbonden programma en zeg bijvoorbeeld:',
  guideLink: 'Handleiding per programma bekijken',
  manualToggle: 'Handmatig instellen',
  manualDesc:
    'Voor een programma dat niet in de lijst staat, of om de instellingen zelf in te voeren.',
  manualSkillTitle: 'Alleen de skill installeren',
  manualMcpTitle: 'MCP-instellingen kopiëren',
} satisfies Record<keyof typeof zh, string>
