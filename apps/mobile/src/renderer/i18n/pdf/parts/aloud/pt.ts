import type { zh } from './zh'

export const pt = {
  pdfAloudMenu: 'Ler em voz alta',
  pdfAloudPrevious: 'Frase anterior',
  pdfAloudNext: 'Próxima frase',
  pdfAloudPlay: 'Ler',
  pdfAloudPause: 'Pausar',
  pdfAloudVoice: 'Voz',
  pdfAloudVoiceNumber: 'Voz {n} ({language})',
  pdfAloudClose: 'Fechar leitura',
  pdfAloudNoText: 'Não há texto para ler.',
  pdfAloudNoVoice:
    'Não há voz para este idioma ({language}). Baixe uma nas configurações do telefone, em conversão de texto em voz.',
  pdfAloudNoEngine:
    'Este telefone não tem conversão de texto em voz. Verifique as configurações do telefone.',
  pdfAloudRecording: 'Não é possível ler em voz alta durante uma gravação.',
  pdfAloudFailed: 'Não foi possível ler em voz alta. Tente novamente.',
} as const satisfies Record<keyof typeof zh, string>
