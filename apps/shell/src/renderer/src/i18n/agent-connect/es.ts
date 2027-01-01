import type { zh } from './zh'

export const es = {
  title: 'Usar GenOffice desde otros programas de IA',
  who: 'Aquí, otros programas de IA usan GenOffice.',
  desc: 'Programas de IA como Claude Desktop, Claude Code y Codex crean, leen y editan documentos con GenOffice. [Conectar] añade GenOffice al archivo de configuración de ese programa.',
  empty:
    'No se encontró ningún programa de IA en este PC. Instala uno, ábrelo una vez y vuelve a abrir esta página, o usa «Configurar a mano» abajo.',
  stateConnected: 'Conectado',
  stateNotConnected: 'No conectado',
  stateUpdate: 'Conectado · actualización disponible',
  stateOccupied: 'Otro programa usa el mismo nombre (ieumoffice)',
  stateManual:
    'La aplicación no puede modificar este archivo de configuración; añade la entrada tú mismo',
  connect: 'Conectar',
  disconnect: 'Desconectar',
  update: 'Actualizar',
  replace: 'Reemplazar',
  copySnippet: 'Copiar la entrada',
  confirmConnect: 'Añade una entrada de GenOffice en {path}.',
  confirmConnectSkill: 'Añade una entrada de GenOffice en {path} e instala el skill en {skills}.',
  confirmReplace:
    'Este nombre ahora inicia {command}. Si lo reemplazas, la entrada iniciará GenOffice.',
  confirmDisconnect: 'Quita la entrada de GenOffice de {path}. El skill se queda instalado.',
  doneRestart:
    'Conectado. Cierra {app} por completo y ábrelo de nuevo para ver las herramientas de GenOffice.',
  doneNewChat:
    'Conectado. Abre un chat nuevo (o una ventana nueva) en {app} para ver las herramientas de GenOffice.',
  doneRemoved: 'Se quitó GenOffice de {app}.',
  failed: 'No se pudo cambiar: {error}',
  checkTitle: 'Comprobar la conexión',
  checkDesc:
    'Inicia una vez el servidor de GenOffice, como lo haría un programa de IA, para ver si responde.',
  checkRun: 'Comprobar',
  checkRunning: 'Comprobando…',
  checkOk: 'El servidor de GenOffice responde · {n} herramientas',
  checkTimeout:
    'No hubo respuesta en 30 segundos. Si el PC está ocupado, inténtalo de nuevo en un momento.',
  checkFailed: 'No se pudo iniciar el servidor: {detail}',
  tryTitle: 'Qué pedir primero',
  tryDesc: 'Abre un chat nuevo en un programa conectado y di, por ejemplo:',
  guideLink: 'Ver la guía de cada programa',
  manualToggle: 'Configurar a mano',
  manualDesc: 'Para un programa que no está en la lista o para escribir la configuración tú mismo.',
  manualSkillTitle: 'Instalar solo el skill',
  manualMcpTitle: 'Copiar la configuración MCP',
} satisfies Record<keyof typeof zh, string>
