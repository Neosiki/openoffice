import type { zh } from './zh'

export const pt = {
  pdfOcrOffer: 'Há páginas digitalizadas',
  pdfOcrStart: 'Reconhecer texto',
  pdfOcrPreparing: 'Procurando páginas para ler…',
  pdfOcrReading: 'Lendo o texto… (página {page} de {total})',
  pdfOcrStop: 'Parar',
  pdfOcrStopped: 'Parou após ler {done} de {total} páginas',
  pdfOcrResume: 'Continuar',
  pdfOcrRetry: 'Tentar novamente',
  pdfOcrProtected:
    'Em um documento protegido por senha, o texto das páginas digitalizadas não é reconhecido. Isso funciona em uma cópia desbloqueada com “{tool}” nas ferramentas de PDF.',
  pdfOcrClose: 'Fechar aviso',
  pdfOcrMenu: 'Reconhecer texto das páginas digitalizadas',
  pdfOcrDone: 'Todo o texto foi lido. Agora você pode pesquisar e copiar.',
  pdfOcrDoneFailed: 'O texto foi lido, mas algumas páginas não puderam ser lidas: {pages}',
  pdfOcrNoText: 'Nenhum texto foi encontrado nas páginas digitalizadas.',
  pdfOcrAllText: 'Não há mais páginas para reconhecer.',
  pdfOcrNotSaved:
    'O documento foi salvo, mas o texto reconhecido não pôde ser adicionado ao arquivo.',
  pdfOcrGettingModel: 'Preparando o modelo de reconhecimento de texto (só na primeira vez)…',
} as const satisfies Record<keyof typeof zh, string>
