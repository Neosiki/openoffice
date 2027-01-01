import type { en } from './en'

export const pt = {
  toEdit: '{count, plural, one {# documento para alterar} other {# documentos para alterar}}',
  toEditLead:
    'Uma cópia de antes é guardada. Depois você pode verificar cada documento e voltar atrás.',
  noneToEdit: 'Não resta nenhum documento para alterar.',
  copiedFrom: 'Cópia alterada de {name}. A formatação, as tabelas e as imagens ficam como estão',
  copyLead:
    'O documento copiado não é alterado. Se o material não diz nada sobre um trecho antigo, a IA pergunta em vez de deixá-lo.',
  way: 'Como criar',
  wayCopy: 'Alterar uma cópia',
  wayNew: 'Escrever do zero',
  cannot:
    '{count, plural, one {# documento que não será alterado} other {# documentos que não serão alterados}}',
  cannotLead: 'Depois de acertar isso no documento, peça de novo.',
  cannotCopy: 'Não é possível alterar uma cópia. {why}',
  moveUp: 'Mover para os documentos que você prepara',
  notMoved: 'Não foi possível mover o documento. Tente de novo.',
  planChanged:
    'Nada começou, porque há um documento que não pode mais ser alterado. Veja o motivo abaixo e comece de novo.',
  planEmpty: 'Há um plano sem nenhum documento que possa começar.',
  askAlways: 'Antes de alterar documentos que você já tem, o plano é sempre mostrado.',
  orderEdit: 'Ordem de alteração',
  orderBoth: 'Ordem de escrita e alteração',
  turnHint: 'Termina um documento e só então passa ao próximo.',
  oneAtATime: 'Esta conexão trabalha em um documento de cada vez.',

  runsTurn: 'Eles são alterados um após o outro.',
  runsTogether: 'Eles são alterados ao mesmo tempo.',
  runsOne: 'Um está sendo alterado.',
  runsTurnBoth: 'Eles são escritos e alterados um após o outro.',
  runsTogetherBoth: 'Eles são escritos e alterados ao mesmo tempo.',
  held: '{count, plural, one {# documento está esperando} other {# documentos estão esperando}}.',
  doneStay: 'Os documentos já concluídos continuam lá.',

  editing: 'A IA está alterando',
  stepThinking: 'Preparando-se',
  stepWriting: 'Alterando o documento',
  stepBuilding: 'Colocando as alterações no documento',
  stopPerson: 'Parou durante a alteração',
  stopClosed: 'O aplicativo foi fechado durante a alteração',
  stopNoDocument: 'A IA terminou sem alterar o documento',

  startUnsaved: 'Ele tem alterações não salvas. Começa quando você salvar',
  startHeld: 'O Word ou outro programa está com ele aberto. Começa quando for fechado',
  startDetached: 'Ele está aberto em uma janela separada. Começa quando você fechar essa janela',
  startAiBusy: 'Uma IA está respondendo na guia deste documento. Começa quando ela terminar',
  startRecovery: 'Há conteúdo para recuperar. Começa quando você abrir o documento e decidir',
  startSameDocument: 'Começa quando outro trabalho neste documento terminar',
  putUnsaved: 'As alterações estão prontas. Entram quando você salvar o documento',
  putHeld: 'As alterações estão prontas. Entram quando o Word ou outro programa fechar o documento',
  putDetached: 'As alterações estão prontas. Entram quando você fechar a janela separada',
  putAiBusy: 'As alterações estão prontas. Entram quando a IA na guia dele terminar de responder',
  putRecovery:
    'As alterações estão prontas. Entram quando você abrir o documento e decidir o que recuperar',
  putSameDocument:
    'As alterações estão prontas. Entram quando outro trabalho neste documento terminar',

  nothingToChange: 'Não havia nada para alterar',
  leftAsYours:
    '{count, plural, one {# lugar que você mesmo editou ficou como estava} other {# lugares que você mesmo editou ficaram como estavam}}',
  leftPlaces: '{count, plural, one {# lugar não incluído} other {# lugares não incluídos}}',
  madeCopied: 'Feito a partir de uma cópia de {name}',

  referenceLead:
    'A uniformização nunca os altera. A IA só os altera depois que você clica em [Começar] em um plano.',
  sourceChanged: '{name} mudou depois disso',
  sourcesChanged: '{count, plural, one {# fonte mudou} other {# fontes mudaram}} depois disso',
  keepAsIs: 'Deixar como está',
  reflect: 'Atualizar',

  byAi: 'Alterado pela IA: {summary}',
  revertNote: 'Só este documento volta a como estava. Os outros ficam como estão.',
  added: 'adicionado:',
  removed: 'removido:',
  emptyRow: 'Linha vazia adicionada',
  left: 'Não incluído',
  leftOf: 'Não incluído: {summary}',
  leftTitle: 'Não incluído em {name}: {count}',
  leftNow: 'Agora:',
  leftWanted: 'Escrito pela IA:',
  leftRemove: 'A IA queria excluir este texto.',
  take: 'Usar o texto da IA',
  takeRemove: 'Excluir este texto',
  copy: 'Copiar texto',
  copied: 'O texto foi copiado.',
  notCopied: 'Não foi possível copiar o texto.',
  leftNote:
    'Você mesmo editou e salvou estes lugares nesse meio-tempo, então eles ficam como você escreveu. “Verificação concluída” também limpa esta lista.',
  leftByHand: 'Quando o aplicativo não acha o lugar de um texto, copie-o e coloque você mesmo.',
  taken: 'O texto da IA agora está no documento.',
  takenRemove: 'O texto foi excluído.',
  notTaken: 'Não foi possível alterar.',
  readsAnew:
    'O texto desse lugar mudou nesse meio-tempo, então nada foi incluído. A lista mostra como ele está agora.',
  nothingToTake: 'Não há mais nada para incluir aí.',

  lineStarted:
    '{count, plural, one {A IA começou a alterar # documento.} other {A IA começou a alterar # documentos.}}',
  lineStartedBoth:
    '{count, plural, one {A IA começou a trabalhar em # documento.} other {A IA começou a trabalhar em # documentos.}}',
  lineAll:
    '{count, plural, one {O documento foi alterado.} other {Os # documentos foram alterados.}}',
  lineAllBoth:
    '{count, plural, one {O documento está pronto.} other {Os # documentos estão prontos.}}',
  lineChanged: '{count, plural, one {# lugar alterado} other {# lugares alterados}} em {name}.',
  lineLeft:
    'Em {name}, {count, plural, one {# lugar que você mesmo editou ficou como estava.} other {# lugares que você mesmo editou ficaram como estavam.}}',
  lineLeftToo:
    '{count, plural, one {# lugar que você mesmo editou ficou como estava.} other {# lugares que você mesmo editou ficaram como estavam.}}',
  lineNothing: 'Não havia nada para alterar em {name}.',
  lineUnsaved: '{name} tem alterações não salvas. A IA está esperando você salvar.',
  lineHeld: 'Outro programa está com {name} aberto. A IA está esperando que ele seja fechado.',
  lineDetached:
    '{name} está aberto em uma janela separada. A IA está esperando que essa janela seja fechada.',
  lineAiBusy: 'Uma IA está respondendo na aba de {name}. Este trabalho espera até ela terminar.',
  lineRecovery:
    'Há conteúdo para recuperar em {name}. Abra o documento e decida o que fazer com ele, e a IA continuará.',
  lineSameDocument: '{name} está esperando o fim de outro trabalho no mesmo documento.',

  tabChanging:
    'A IA está alterando este documento. Você pode continuar escrevendo. Se houver algo não salvo, as alterações esperam até você salvar.',
  tabReady: 'As alterações da IA estão prontas. Entram quando você salvar.',
  tabChanged:
    'A IA alterou {count, plural, one {# lugar} other {# lugares}} e reabriu o documento. O histórico de desfazer foi perdido, mas você pode voltar atrás aqui.',
  tabNoneChanged:
    '{count, plural, one {# lugar ficou como você mesmo escreveu.} other {# lugares ficaram como você mesmo escreveu.}} Nada mais foi alterado.',
  tabCheck: 'Ver os lugares alterados',
  tabCheckLeft: 'Ver estes lugares',
  tabLine: 'Documento que a IA está alterando',
} satisfies Record<keyof typeof en, string>
