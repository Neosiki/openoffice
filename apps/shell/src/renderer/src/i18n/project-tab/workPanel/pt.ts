import type { en } from './en'

export const pt = {
  title: 'Delegar trabalho',

  lineStarted:
    '{count, plural, one {A IA começou a escrever # documento.} other {A IA começou a escrever # documentos.}}',
  lineMade: 'Documento criado: {name}.',
  lineMadeAsHwpx:
    'Documento criado: {name}. Não foi possível criá-lo como .hwp, então é um arquivo .hwpx.',
  lineAsking: '{count, plural, one {Há # pergunta} other {Há # perguntas}} sobre {name}.',
  lineStopped: '{count, plural, one {# documento parou} other {# documentos pararam}}.',
  lineStoppedWhy:
    '{count, plural, one {# documento parou} other {# documentos pararam}}. Motivo: {why}.',
  lineAllMade:
    '{count, plural, one {O documento novo está pronto.} other {Os # documentos novos estão prontos.}}',
  lineAnswerFailed: 'Não foi possível escrever a resposta final.',
  lineGone: '{name} não foi encontrado. Talvez tenha sido excluído, renomeado ou movido.',

  ruleTitle: 'Adicionar isto às instruções?',
  ruleAddress: 'Contém um endereço da internet. Verifique se foi você que pediu isso.',
  ruleTake: 'Adicionar',
  ruleDismiss: 'Não adicionar',
  ruleTaken: 'Adicionado',
  ruleDismissed: 'Não adicionado',

  ownTalkAi: 'Este projeto está configurado para usar {name} na conversa.',
  ownWriteAi: 'Este projeto está configurado para usar {name} na escrita dos documentos.',

  draftOffer: 'Fazer rascunho com IA',
  draftOfferLead:
    'Este projeto ainda não tem instruções. A IA pode fazer um rascunho a partir dos documentos que você tem.',
  draftTitle: 'Rascunho das instruções',
  draftLead:
    'A IA lê o começo dos documentos que você escolher e sugere frases sobre como você trabalha neste projeto. Depois você escolhe quais entram.',
  draftPicked: 'Escolhidos: {count} de no máximo {most}',
  draftMake: 'Fazer rascunho',
  draftAbout: 'Que tipo de trabalho é este projeto?',
  draftAboutLead:
    'Não há nenhum documento que a IA possa ler. Descreva o trabalho, e ela parte daí.',
  draftAboutHint: 'Por exemplo: uma oficina a cada primavera, com um aviso e um relatório',
  draftRunning:
    'Lendo {count, plural, one {# documento} other {# documentos}} e procurando frases…',
  draftRunningAbout: 'Escrevendo frases a partir da sua descrição…',
  draftGoesOn: 'Isso continua mesmo que você saia desta tela.',
  draftUnread: 'Não foi possível ler os documentos escolhidos',
  draftFilesGone: 'Os documentos escolhidos não podem ser lidos agora. Escolha outros.',
  draftNoTools:
    'O modelo de IA escolhido não consegue fazer um rascunho. Escolha outra IA em Configurações.',
  draftOtherFiles: 'Escolher outros documentos',
  rulesTitle: 'Frases para as instruções',
  rulesLead:
    '{count, plural, one {Encontradas em # documento.} other {Encontradas em # documentos.}} Escolha as que devem entrar e altere-as se precisar.',
  rulesLeadAbout:
    'Escritas a partir da sua descrição. Escolha as que devem entrar e altere-as se precisar.',
  rulesNone: 'Nenhuma frase que sirva de instrução foi encontrada.',
  ruleFromMore: '{names} e mais {count}',
  ruleLeftOut: 'Não escolhida porque contém um endereço da internet',
  ruleHolds: 'Contém um endereço da internet',
  ruleField: 'Frase',
  ruleInvalid: 'Digite uma só frase de até {most} caracteres.',
  ruleOpen: 'Você está alterando uma frase. Conclua ou cancele a alteração primeiro.',
  rulesFoot: 'Você pode alterá-las quando quiser em Configurações, em Instruções.',
  rulesAdd: 'Adicionar {count, plural, one {# frase} other {# frases}}',
  rulesAdded:
    '{count, plural, one {# frase adicionada} other {# frases adicionadas}} às instruções.',

  whenWriting: 'Ao escrever documentos',
  ask: 'Mostrar o plano antes de começar',
  askHint: 'Mostra como o trabalho foi dividido e espera você clicar em [Começar].',
  cap: 'Documentos ao mesmo tempo',
  capHint: 'Automático depende da memória livre do PC.',
  capAuto: 'Automático',
  capUpTo: 'Até {count}',
  awake: 'Não deixar o PC entrar em suspensão durante a escrita',
  awakeHint: 'A tela ainda pode se apagar.',
  notify: 'Avisar quando terminar ou houver uma pergunta',
  notifyHint: 'Só quando o GenOffice não está em primeiro plano.',
  settingFailed: 'Não foi possível salvar a alteração. Tudo ficou como estava.',

  ais: 'IA a usar',
  talkAi: 'Conversa',
  talkAiHint: 'Divide o trabalho e responde.',
  talkAiApp: 'A IA escolhida em Configurações',
  writeAi: 'Escrita dos documentos',
  writeAiHint: 'Escreve os documentos que você delega.',
  writeAiSame: 'A mesma da conversa',
  aiCannotWrite: '{name} · não consegue criar documentos',
  writeAiNoTools: 'Este modelo não consegue criar documentos. Escolha outra IA.',
  aiUnusable:
    'Esta IA não pode ser usada agora. Conecte-a ou escolha outra. Ela nunca é trocada automaticamente.',
  bothCompanies: 'O conteúdo dos documentos vai para as duas empresas: {names}.',
  alwaysAsks: 'Com {name}, o plano sempre aparece e os documentos são escritos um de cada vez.',
} satisfies Record<keyof typeof en, string>
