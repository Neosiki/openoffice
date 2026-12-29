import type { zh } from './zh'

export const pt = {
  driveTitle: 'Google Drive',
  drivePick: 'Escolher no Google Drive',
  driveSearch: 'Pesquisar nos arquivos escolhidos',
  driveEmpty: 'Nenhum arquivo ainda. Clique em “Escolher no Google Drive” para selecionar alguns.',
  driveNoMatches: 'Nenhum arquivo correspondente.',
  driveLoadMore: 'Mostrar mais',
  driveGoogle: 'Formato Google',
  driveReadOnly: 'Somente leitura',
  driveUnsupported: 'Este aplicativo não consegue abrir este tipo de arquivo.',
  driveErrNotConnected: 'O Google Drive foi desconectado. Conecte novamente nas Configurações.',
  driveErrNotFound: 'Arquivo não encontrado. Ele foi excluído ou esta conta não consegue vê-lo.',
  driveErrForbidden: 'Esta conta não tem permissão para baixar este arquivo.',
  driveErrTooLarge: 'O arquivo é grande demais para abrir.',
  driveErrRateLimit:
    'O Google está segurando as solicitações por um momento. Tente novamente em instantes.',
  driveErrNetwork: 'Não foi possível acessar o Google Drive. Verifique sua conexão com a internet.',
  driveFailDenied: 'A conexão não foi feita porque o Google não a permitiu.',
  driveFailScope:
    'A conexão não foi feita porque o acesso ao Drive não foi marcado. Conecte novamente e marque o item do Drive.',
  driveFailTraining: 'Primeiro marque o item sobre treinamento de modelos acima.',
  driveConnect: 'Conectar o Google Drive',
  driveDisconnect: 'Desconectar',
  driveExpired:
    'O Google encerrou a conexão: o acesso foi removido ou o login expirou. Conecte novamente.',
  driveAiAccess: 'Deixar a IA encontrar e ler arquivos no Drive',
  driveTrainingTitle: 'Antes de usar arquivos do Drive com IA',
  driveTrainingAck:
    'O treinamento de modelos está desativado nas contas de IA que uso com arquivos do Drive',
  driveAskChanged: '“{name}” foi alterado no Google Drive depois que você o abriu.',
  driveAskReadOnly: 'Você não pode editar “{name}” no Google Drive.',
  driveAskGone: '“{name}” não está mais no Google Drive ou esta conta não consegue vê-lo.',
  driveOverwrite: 'Substituir no Drive',
  driveCopy: 'Salvar uma cópia no Drive',
  driveCopySuffix: 'cópia',
  driveSavedOffice:
    '“{name}” é um documento Google, por isso ficou como estava. Suas alterações foram salvas no Google Drive como “{copyName}”.',
  driveSavedCopy: 'Suas alterações foram salvas no Google Drive como “{copyName}”.',
  driveFreeAi:
    'Arquivos do Drive não são enviados a uma conexão de IA gratuita, que pode treinar com eles. Escolha outra IA primeiro',
  driveSolarFree:
    'Enquanto o consentimento de uso de dados do Solar Free estiver ligado, os arquivos do Google Drive não são enviados a ele. Desligue o consentimento em Configurações → IA ou escolha outra IA',
  driveOffHint: 'Conecte para abrir e salvar os arquivos que escolher',
  driveNote:
    'Aqui aparecem apenas os arquivos escolhidos na janela do Google. Ao salvar, eles voltam para o Drive.',
  driveSaveOffice: 'é salvo como arquivo do Office',
  driveWaiting: 'aguardando envio',
  driveKeptHere: 'salvo apenas neste dispositivo',
  driveAdded: 'Arquivos adicionados à lista: {count}',
  driveErrDisk: 'Não foi possível salvar o arquivo neste dispositivo.',
  driveNoPlay: 'Este dispositivo não tem o Google Play Services e não pode se conectar.',
  driveDesc:
    'Abra e edite os arquivos que escolher no Drive; ao salvar, eles voltam para o Drive. O aplicativo vê apenas os arquivos que você escolhe.',
  driveTrainingBody:
    'O Google não permite enviar arquivos do Drive a uma IA que os use para treinar seus modelos. Em um plano pessoal do ChatGPT, desative o treinamento em Configurações → Controles de dados → “Melhorar o modelo para todos”. A IA usada com chave de API não treina por padrão. A IA gratuita nunca recebe arquivos do Drive.',
  driveAiAccessDesc:
    'Ela lê apenas os arquivos escolhidos aqui, e o que lê vai para a IA que você usa. Não pode alterá-los nem excluí-los.',
  driveConnection: 'Conexão',
  driveDisconnectNote:
    'Desconecta apenas este dispositivo; os outros continuam conectados. Para remover todo o acesso do aplicativo, exclua-o nas conexões de terceiros da sua Conta do Google.',
  driveCopies: 'Cópias neste dispositivo',
  driveCopiesHint: 'Documentos ainda não enviados são mantidos',
  driveClear: 'Limpar',
  driveChangedTitle: 'O arquivo no Drive mudou',
  driveAskDetail: 'Suas alterações estão salvas neste dispositivo. O que fazer no Drive?',
  driveKeep: 'Manter só neste dispositivo',
  driveUploadFailed:
    'Não foi possível enviar “{name}” para o Google Drive. Suas alterações estão salvas neste dispositivo, e o aplicativo tentará de novo.',
  driveHelp1:
    'Vá em Configurações → Google Drive e toque em [Conectar o Google Drive]. Antes, confirme o item sobre o treinamento da IA.',
  driveHelp2:
    'Na guia de pastas, abra Google Drive e toque em [Escolher no Google Drive]: a janela do Google se abre. O aplicativo vê apenas os arquivos escolhidos ali, e eles ficam na lista para a próxima vez.',
  driveHelp3:
    'Ao salvar, o arquivo no Drive também muda. Sem internet, ele fica salvo neste dispositivo e o aplicativo o envia depois. Se o arquivo mudou no Drive depois de aberto, o aplicativo pergunta antes de substituir.',
  driveHelp4:
    'Arquivos do Google Docs, Planilhas e Apresentações abrem como arquivos do Office. Ao salvar, o original fica como está e um novo arquivo do Office é criado no Drive.',
} satisfies Record<keyof typeof zh, string>
