import type { zh } from './zh'

export const es = {
  pdfRecordTool: 'Grabar',
  pdfRecordHint: 'Lo que escribe guarda su momento',
  pdfRecordPause: 'Pausar',
  pdfRecordFinish: 'Terminar',
  pdfRecordBusy: 'Se está grabando una nota de voz. Termine primero esa grabación.',
  pdfRecordAdded: 'La grabación está en el documento · {time}, {size}',
  pdfRecordFailed:
    'No se pudo poner la grabación en el documento. Está en «Grabaciones sin guardar», en el inicio.',
  pdfRecordListen: 'Escuchar la grabación',
  pdfRecordList: 'Grabaciones',
  pdfRecordMore: 'Más opciones de {name}',
  pdfRecordDeleted: 'Grabación eliminada. Al guardar, el sonido también desaparece del archivo.',
} as const satisfies Record<keyof typeof zh, string>
