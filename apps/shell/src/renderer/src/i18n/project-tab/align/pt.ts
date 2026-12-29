import type { en } from './en'

export const pt = {
  title: 'Lugares a uniformizar',
  titleCount: 'Lugares a uniformizar: {count}',
  lead: 'O conteúdo comum mudou, e estes lugares ainda têm o antigo. Cada documento mantém seu jeito de escrever.',
  reading: 'Procurando lugares a uniformizar…',

  short: 'Como abreviar agora, no lugar de “{short}”?',
  shortSave: 'Usar',

  tickDocument: 'Todos os lugares certos em {name}',
  places: '{count, plural, one {# lugar} other {# lugares}}',
  picked: '{picked} de {count, plural, one {# lugar} other {# lugares}}',
  openNote:
    'Este documento está aberto. Uniformizá-lo apaga o histórico de desfazer e o que você estava digitando no painel de IA.',
  openNoteNoAi: 'Este documento está aberto. Uniformizá-lo apaga o histórico de desfazer.',
  tracked:
    'O controle de alterações está ativado neste documento, ou ainda há alterações controladas nele. O que o aplicativo altera não é registrado, então nada fica marcado até você marcar.',
  becomes: 'passa a ser',
  keep: 'Deixar como está',
  released: 'Foi desmarcado porque não pode ser alterado junto com o lugar que você marcou.',

  near: 'Texto parecido',
  nearLead:
    'Pode ser conteúdo antigo, mas não está escrito de um jeito que o aplicativo conheça. Ele não mexe aqui.',
  nearMore: 'e {count, plural, one {mais # lugar} other {mais # lugares}}',
  manual: 'Para você alterar',
  kept: '{count, plural, one {# lugar deixado como está} other {# lugares deixados como estão}}',
  keptAgain: 'Mostrar de novo',
  unread: 'Documentos que não puderam ser lidos',
  references:
    '{count, plural, one {# documento de referência também tem} other {# documentos de referência também têm}} conteúdo antigo (não alterado).',

  local: 'A busca e a alteração são feitas neste PC. Nenhum uso da IA é gasto.',
  localNoAi: 'A busca e a alteração são feitas neste PC.',
  willKeep:
    '{count, plural, one {# lugar certo que você desmarcou ficará como está e não contará mais como antigo} other {# lugares certos que você desmarcou ficarão como estão e não contarão mais como antigos}}.',
  later: 'Mais tarde',
  align: 'Uniformizar {count, plural, one {# lugar} other {# lugares}}',
  aligning: 'Uniformizando…',

  busy: 'Outra uniformização ainda está em andamento. Tente de novo daqui a pouco.',
  stale:
    'O conteúdo comum mudou nesse meio-tempo, então os lugares foram procurados de novo. Confira e pressione o botão outra vez.',
  broken: 'Algo deu errado ao uniformizar. Abaixo está o que resta agora.',

  done: 'Uniformizados: {done}',
  doneSome: 'Uniformizados: {done}, não uniformizados: {failed}',
  changed: '{count, plural, one {# lugar uniformizado} other {# lugares uniformizados}}',
  notAligned: 'Não uniformizado',
  changedSince:
    'O documento mudou nesse meio-tempo, então os lugares dele foram procurados de novo.',
  stuck:
    'O arquivo foi uniformizado, mas a guia aberta ainda mostra o texto antigo. Feche-a e abra o documento de novo.',
  left: 'Ainda antigo: {list}.',
  leftAt: '{where} ({count, plural, one {# lugar} other {# lugares}})',
  leftMore: '{count, plural, one {mais # lugar} other {mais # lugares}}',

  lookingAgain: 'Procurando o que resta…',
  lookFailed: 'Não foi possível procurar o que resta.',
  closing:
    '{places, plural, one {# lugar uniformizado} other {# lugares uniformizados}} em {documents, plural, one {# documento} other {# documentos}} que você prepara.',
  noneLeft: 'Não resta conteúdo antigo nas formas de escrever que o aplicativo conhece.',
  noneLeftHere:
    'Neste documento, não resta conteúdo antigo nas formas de escrever que o aplicativo conhece.',
  noneLeftOf: '{names}: não resta conteúdo antigo nas formas de escrever que o aplicativo conhece.',
  notLooked:
    'Expressões contadas, como “duas semanas atrás”, e texto em imagens não são procurados.',
  remaining: 'O que resta: {list}.',
  remainingOld: '{count, plural, one {# conteúdo antigo} other {# conteúdos antigos}}',
  remainingCheck: '{count, plural, one {# lugar} other {# lugares}} a decidir',
  remainingNear: '{count, plural, one {# texto parecido} other {# textos parecidos}}',
  remainingManual: '{count, plural, one {# lugar} other {# lugares}} para você alterar',
  remainingKept:
    '{count, plural, one {# lugar deixado como está} other {# lugares deixados como estão}}',
  remainingUnread:
    '{count, plural, one {# documento que não pôde ser lido} other {# documentos que não puderam ser lidos}}',

  slideNumber: 'Slide {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Corpo do texto',
  areaTable: 'Tabela',
  areaHeader: 'Cabeçalho',
  areaFooter: 'Rodapé',
  areaFootnote: 'Nota de rodapé',
  areaEndnote: 'Nota de fim',
  areaTextbox: 'Caixa de texto',
  areaComment: 'Comentário',
  areaSlide: 'Slide',
  areaNotes: 'Anotações',
  areaMaster: 'Slide mestre',
  areaChart: 'Gráfico',
  areaCell: 'Célula',
  areaSheetHeader: 'Cabeçalho ou rodapé',
  areaSheetName: 'Nome da planilha',
  areaFormula: 'Fórmula',
  areaField: 'Campo',
  areaTopic: 'Tópico',
  areaTopicNote: 'Nota do tópico',
  areaCode: 'Código',
  areaFileName: 'Nome do arquivo',
  areaOther: 'Outro lugar',

  whyOtherYearWord: 'Antes há palavras como “ano passado”, então pode se tratar de outro ano.',
  whyOtherYearNearby: 'Outro ano aparece no mesmo parágrafo.',
  whyTwoDigitYear: 'O ano só tem dois dígitos, então pode não ser uma data.',
  whyNoWeekday: 'Não há dia da semana ao lado, então pode não ser uma data.',
  whyWrongWeekday: 'O dia da semana ao lado não corresponde a essa data.',
  whyUnknownWeekday: 'O dia da semana ao lado não pode ser reescrito. Confira você mesmo.',
  whyDayMonthOrder: 'Não está claro qual número é o dia e qual é o mês.',
  whyNoMeridiem: 'Não está claro se é de manhã ou à tarde.',
  whyRange: 'É um lado de um intervalo que pode deixar de fazer sentido.',
  whyBareNumber: 'É um número sem moeda, então pode não ser uma quantia.',
  whyInexact: 'A nova quantia não dá um número exato nesta unidade.',
  whyPartOfWord: 'Pode ser parte de outra palavra.',
  whyNoShort: 'O novo valor não tem forma abreviada, então aqui entra o texto completo.',
  whySameAsOther: 'É igual ao valor atual de: {names}.',
  whyTwoItems:
    'Aqui ele é alterado como “{name}”. O mesmo valor antigo era usado em “{names}”, então só dá para escolher um deles.',
  whyRepeatedColumn: 'A mesma data se repete nesta coluna, como em um livro-caixa ou uma escala.',
  whyNumberCell: 'Outras células podem fazer cálculos com este número.',
  whyKeptBefore: 'Você já deixou este lugar como está antes.',

  manualFormula: 'Faz parte de uma fórmula.',
  manualSheetName: 'É o nome de uma planilha.',
  manualAutoDate: 'É uma data que o programa preenche sozinho.',
  manualField: 'Faz parte de um campo.',
  manualChartData: 'Vem dos dados de um gráfico.',
  manualCode: 'Está em código ou em uma parte da página que não aparece.',
  manualEncoding: 'O arquivo não está salvo como UTF-8.',
  manualFormat: 'O aplicativo não altera arquivos deste formato.',
  manualFileName: 'Está no nome do arquivo.',
} satisfies Record<keyof typeof en, string>
