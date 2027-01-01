import type { WorkTexts } from './en'

export const pt: WorkTexts = {
  note: {
    started: 'Documentos que começaram a ser escritos: {count}',
    made: 'Documento criado: {name}',
    madeAsHwpx:
      'Documento criado: {name}. Não foi possível criá-lo como .hwp, então está em .hwpx.',
    asking: 'Perguntas sobre {name}: {count}',
    stopped: 'Documentos parados: {count}',
    stoppedCannot: 'Documentos parados porque não podem ser alterados no estado atual: {count}',
    allMade: 'Todos os documentos novos estão prontos: {count}',
    startedChanging: 'Documentos que começaram a ser alterados: {count}',
    changed: 'Trechos alterados em {name}: {count}',
    leftAsWritten: 'Trechos de {name} que você editou e que ficaram como estavam: {count}',
    nothingToChange: 'Não havia nada para alterar em {name}.',
    allChanged: 'Todos os documentos foram alterados: {count}',
    allDone: 'Todos os documentos estão prontos: {count}',
    waitsUnsaved: '{name} tem alterações não salvas. A IA está esperando você salvar.',
    waitsHeld: 'Outro programa está com {name} aberto. A IA está esperando que ele seja fechado.',
    waitsDetached:
      '{name} está aberto em uma janela separada. A IA está esperando que essa janela seja fechada.',
    waitsAiBusy: 'Uma IA está respondendo na aba de {name}. Este trabalho espera até ela terminar.',
    waitsRecovery:
      'Há conteúdo para recuperar em {name}. Abra o documento e decida o que fazer com ele, e a IA continuará.',
    waitsSameDocument: '{name} está esperando o fim de outro trabalho no mesmo documento.',
    answerFailed: 'Não foi possível escrever a resposta final.',
    reflectOne: 'Incorporar as alterações de {name}',
    reflectMany: 'Incorporar as alterações dos arquivos de origem: {count}',
  },
  shell: {
    closingMessage: 'Alguns documentos ainda não estão prontos.',
    closingDetail:
      'Documentos restantes: {count}. Se você fechar agora, eles param, e você poderá retomá-los na próxima vez que abrir o aplicativo.',
    stopAndClose: 'Parar e fechar',
    keepWriting: 'Continuar trabalhando',
    notifyAsking: 'Há perguntas sobre {name}.',
    notifyStopped: 'Parou: {names}',
    notifyFinished: 'Todos os documentos novos estão prontos: {names}',
    notifyDone: 'Todos os documentos estão prontos: {names}',
    moreNames: '{names} e mais {count}',
  },
}
