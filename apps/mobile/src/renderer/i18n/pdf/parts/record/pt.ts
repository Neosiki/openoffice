import type { zh } from './zh'

export const pt = {
  pdfRecordTool: 'Gravar',
  pdfRecordHint: 'O que você escreve guarda o momento',
  pdfRecordPause: 'Pausar',
  pdfRecordFinish: 'Encerrar',
  pdfRecordBusy: 'Uma nota de voz está sendo gravada. Encerre essa gravação primeiro.',
  pdfRecordAdded: 'A gravação está no documento · {time}, {size}',
  pdfRecordFailed:
    'Não foi possível colocar a gravação no documento. Ela está em “Gravações não salvas”, na tela inicial.',
  pdfRecordListen: 'Ouvir a gravação',
  pdfRecordList: 'Gravações',
  pdfRecordMore: 'Mais opções de {name}',
  pdfRecordDeleted: 'Gravação excluída. Ao salvar, o som também some do arquivo.',
} as const satisfies Record<keyof typeof zh, string>
