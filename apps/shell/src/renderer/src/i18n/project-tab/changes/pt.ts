import type { en } from './en'

export const pt = {
  title: 'Lugares alterados em {name}',
  titleCount: 'Lugares alterados em {name}: {count}',
  lead: 'O aplicativo guardou uma cópia de antes de cada uniformização, então você pode voltar atrás mesmo depois de fechar o documento. “Verificação concluída” exclui as cópias. De qualquer forma, elas são excluídas depois de 30 dias.',
  reading: 'Lendo os lugares alterados…',
  none: 'Não há lugares alterados a verificar.',
  changedTo: 'passou a ser',

  revertNote: 'O conteúdo comum mantém seu valor.',
  openNote:
    'Este documento está aberto. Ele será reaberto, e o histórico de desfazer e o que você estava digitando no painel de IA serão perdidos.',
  openNoteNoAi:
    'Este documento está aberto. Ele será reaberto, e o histórico de desfazer será perdido.',
  revert: 'Voltar atrás',
  ask: 'O que foi editado depois também será perdido.',
  askNo: 'Cancelar',
  reverted: 'O documento voltou a como estava antes da uniformização.',
  revertedAt: 'Voltou atrás: {when}.',
  undo: 'Refazer a uniformização',
  undone: 'O documento está uniformizado de novo.',
  stuck:
    'O arquivo foi alterado, mas a guia aberta ainda mostra o texto antigo. Feche-a e abra o documento de novo.',

  gone: 'O arquivo não foi encontrado. Talvez tenha sido renomeado. Você pode salvar a cópia de antes da última uniformização.',
  exportCopy: 'Salvar a cópia como…',
  exportFailed:
    'Não foi possível salvar ali. Escolha outro nome, que não seja o de um arquivo aberto.',

  notReverted: 'Não foi possível voltar atrás.',
  notUndone: 'Não foi possível refazer a uniformização.',
  whyPassword: 'O documento tem senha, então não dá para voltar atrás.',
  whyNoCopy: 'A cópia não pôde ser lida ou criada.',
  whyChangedSince: 'O documento foi salvo nesse meio-tempo. Confira-o e tente de novo.',
  nothing: 'Não há mais nada a desfazer.',

  confirm: 'Verificação concluída',
} satisfies Record<keyof typeof en, string>
