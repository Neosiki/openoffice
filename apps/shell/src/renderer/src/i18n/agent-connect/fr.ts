import type { zh } from './zh'

export const fr = {
  title: 'Utiliser GenOffice depuis d’autres programmes d’IA',
  who: 'Ici, d’autres programmes d’IA utilisent GenOffice.',
  desc: 'Des programmes d’IA comme Claude Desktop, Claude Code et Codex créent, lisent et modifient des documents avec GenOffice. [Connecter] ajoute GenOffice au fichier de paramètres de ce programme.',
  empty:
    'Aucun programme d’IA n’a été trouvé sur ce PC. Installez-en un, lancez-le une fois puis rouvrez cette page, ou utilisez « Configurer à la main » ci-dessous.',
  stateConnected: 'Connecté',
  stateNotConnected: 'Non connecté',
  stateUpdate: 'Connecté · mise à jour disponible',
  stateOccupied: 'Un autre programme utilise le même nom (ieumoffice)',
  stateManual: 'L’app ne peut pas modifier ce fichier de paramètres ; ajoutez l’entrée vous-même',
  connect: 'Connecter',
  disconnect: 'Déconnecter',
  update: 'Mettre à jour',
  replace: 'Remplacer',
  copySnippet: 'Copier l’entrée',
  confirmConnect: 'Ajoute une entrée GenOffice dans {path}.',
  confirmConnectSkill:
    'Ajoute une entrée GenOffice dans {path} et installe le skill dans {skills}.',
  confirmReplace:
    'Ce nom lance actuellement {command}. Si vous le remplacez, l’entrée lancera GenOffice.',
  confirmDisconnect: 'Retire l’entrée GenOffice de {path}. Le skill reste en place.',
  doneRestart:
    'Connecté. Quittez complètement {app}, puis rouvrez-le pour voir les outils GenOffice.',
  doneNewChat:
    'Connecté. Ouvrez une nouvelle discussion (ou fenêtre) dans {app} pour voir les outils GenOffice.',
  doneRemoved: 'GenOffice a été retiré de {app}.',
  failed: 'Impossible de modifier : {error}',
  checkTitle: 'Vérifier la connexion',
  checkDesc:
    'Lance une fois le serveur GenOffice, comme le ferait un programme d’IA, pour voir s’il répond.',
  checkRun: 'Vérifier',
  checkRunning: 'Vérification…',
  checkOk: 'Le serveur GenOffice répond · {n} outils',
  checkTimeout: 'Aucune réponse en 30 secondes. Si le PC est occupé, réessayez dans un instant.',
  checkFailed: 'Le serveur n’a pas démarré : {detail}',
  tryTitle: 'Quoi demander en premier',
  tryDesc: 'Ouvrez une nouvelle discussion dans un programme connecté et dites par exemple :',
  guideLink: 'Voir le guide de chaque programme',
  manualToggle: 'Configurer à la main',
  manualDesc: 'Pour un programme absent de la liste, ou pour saisir les paramètres vous-même.',
  manualSkillTitle: 'Installer seulement le skill',
  manualMcpTitle: 'Copier les paramètres MCP',
} satisfies Record<keyof typeof zh, string>
