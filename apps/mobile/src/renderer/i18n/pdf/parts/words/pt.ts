import type { zh } from './zh'

export const pt = {
  pdfWordsTurn: 'Converter em texto',
  pdfWordsToText: 'Em texto',
  pdfWordsCorrect: 'Você pode corrigir as letras erradas aqui.',
  pdfWordsNothing: 'Não foi possível ler a escrita. Você pode digitar o texto.',
  pdfWordsBox: 'Converter em caixa de texto',
  pdfWordsCopy: 'Copiar só o texto',
  pdfWordsCopied: 'Texto copiado',
  pdfWordsCopyFailed: 'Não foi possível copiar o texto',
  pdfWordsReading: 'Lendo a escrita à mão',
  pdfWordsReadFailed: 'Não foi possível ler a escrita à mão. Tente novamente.',
  pdfWordsTitle: 'Reconhecimento de escrita',
  pdfWordsAbout:
    'Para converter a escrita à mão em texto ou pesquisá-la, é preciso baixar uma vez os dados de reconhecimento (cerca de 20 MB). Depois disso, funciona sem internet.',
  pdfWordsStays: 'O que você escreve é lido apenas neste dispositivo e não é enviado para fora.',
  pdfWordsMlKit:
    'No Android, o Google ML Kit envia ao Google métricas de uso, como informações do dispositivo, versão do aplicativo e códigos de erro.',
  pdfWordsWifi: 'Baixar somente no Wi‑Fi',
  pdfWordsGet: 'Baixar',
  pdfWordsGetting: 'Baixando os dados de reconhecimento',
  pdfWordsGettingOn: 'O download continua mesmo que você feche isto.',
  pdfWordsReady: 'Dados de reconhecimento de escrita baixados',
  pdfWordsOffline: 'Sem conexão com a internet. Conecte-se e baixe novamente.',
  pdfWordsNoWifi: 'Sem Wi‑Fi. Conecte-se ao Wi‑Fi ou desative a chave acima e baixe novamente.',
  pdfWordsNoSpace: 'Espaço insuficiente. Libere espaço e baixe novamente.',
  pdfWordsNotHere: 'Este dispositivo não consegue ler escrita à mão.',
  pdfWordsFailed:
    'Não foi possível baixar os dados de reconhecimento. Tente novamente em instantes.',
  pdfWordsFind: 'Pesquisar também na escrita',
  pdfWordsFindClose: 'Não sugerir a pesquisa na escrita',
  pdfWordsHit: 'Escrita',
} as const satisfies Record<keyof typeof zh, string>
