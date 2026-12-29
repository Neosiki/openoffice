import type { WorkTexts } from './en'

export const pt: WorkTexts = {
  note: {
    started: 'Documentos que começaram a ser escritos: {count}',
    made: 'Documento criado: {name}',
    madeAsHwpx:
      'Documento criado: {name}. Não foi possível criá-lo como .hwp, então está em .hwpx.',
    asking: 'Perguntas sobre {name}: {count}',
    stopped: 'Documentos parados: {count}',
    allMade: 'Todos os documentos novos estão prontos: {count}',
    answerFailed: 'Não foi possível escrever a resposta final.',
  },
  shell: {
    closingMessage: 'A IA ainda está escrevendo documentos.',
    closingDetail:
      'Documentos restantes: {count}. Se você fechar agora, eles param, e você poderá retomá-los na próxima vez que abrir o aplicativo.',
    stopAndClose: 'Parar e fechar',
    keepWriting: 'Continuar escrevendo',
    notifyAsking: 'Há perguntas sobre {name}.',
    notifyStopped: 'Parou: {names}',
    notifyFinished: 'Todos os documentos novos estão prontos: {names}',
    moreNames: '{names} e mais {count}',
  },
}
