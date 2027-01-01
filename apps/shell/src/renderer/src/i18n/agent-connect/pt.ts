import type { zh } from './zh'

export const pt = {
  title: 'Usar o GenOffice em outros programas de IA',
  who: 'Aqui, outros programas de IA usam o GenOffice.',
  desc: 'Programas de IA como Claude Desktop, Claude Code e Codex criam, leem e editam documentos com o GenOffice. [Conectar] adiciona o GenOffice ao arquivo de configurações desse programa.',
  empty:
    'Nenhum programa de IA foi encontrado neste PC. Instale um, abra-o uma vez e reabra esta página, ou use “Configurar manualmente” abaixo.',
  stateConnected: 'Conectado',
  stateNotConnected: 'Não conectado',
  stateUpdate: 'Conectado · atualização disponível',
  stateOccupied: 'Outro programa usa o mesmo nome (ieumoffice)',
  stateManual:
    'O aplicativo não consegue alterar este arquivo de configurações; adicione a entrada você mesmo',
  connect: 'Conectar',
  disconnect: 'Desconectar',
  update: 'Atualizar',
  replace: 'Substituir',
  copySnippet: 'Copiar a entrada',
  confirmConnect: 'Adiciona uma entrada do GenOffice em {path}.',
  confirmConnectSkill: 'Adiciona uma entrada do GenOffice em {path} e instala o skill em {skills}.',
  confirmReplace:
    'Este nome agora inicia {command}. Ao substituir, a entrada passa a iniciar o GenOffice.',
  confirmDisconnect: 'Remove a entrada do GenOffice de {path}. O skill continua instalado.',
  doneRestart:
    'Conectado. Feche {app} por completo e abra de novo para ver as ferramentas do GenOffice.',
  doneNewChat:
    'Conectado. Abra um chat novo (ou uma janela nova) em {app} para ver as ferramentas do GenOffice.',
  doneRemoved: 'O GenOffice foi removido de {app}.',
  failed: 'Não foi possível alterar: {error}',
  checkTitle: 'Verificar conexão',
  checkDesc:
    'Inicia o servidor do GenOffice uma vez, como um programa de IA faria, para ver se ele responde.',
  checkRun: 'Verificar',
  checkRunning: 'Verificando…',
  checkOk: 'O servidor do GenOffice responde · {n} ferramentas',
  checkTimeout:
    'Nenhuma resposta em 30 segundos. Se o PC estiver ocupado, tente de novo daqui a pouco.',
  checkFailed: 'Não foi possível iniciar o servidor: {detail}',
  tryTitle: 'O que pedir primeiro',
  tryDesc: 'Abra um chat novo em um programa conectado e diga, por exemplo:',
  guideLink: 'Ver o guia de cada programa',
  manualToggle: 'Configurar manualmente',
  manualDesc: 'Para um programa que não está na lista ou para inserir as configurações você mesmo.',
  manualSkillTitle: 'Instalar só o skill',
  manualMcpTitle: 'Copiar as configurações MCP',
} satisfies Record<keyof typeof zh, string>
