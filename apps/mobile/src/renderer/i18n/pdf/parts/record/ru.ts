import type { zh } from './zh'

export const ru = {
  pdfRecordTool: 'Записать звук',
  pdfRecordHint: 'К написанному добавляется время',
  pdfRecordPause: 'Пауза',
  pdfRecordFinish: 'Завершить',
  pdfRecordBusy: 'Идёт запись голосовой заметки. Сначала завершите её.',
  pdfRecordAdded: 'Запись добавлена в документ · {time}, {size}',
  pdfRecordFailed:
    'Не удалось добавить запись в документ. Она осталась на главном экране в разделе «Несохранённые записи».',
  pdfRecordListen: 'Прослушать запись',
  pdfRecordList: 'Записи',
  pdfRecordMore: 'Ещё для «{name}»',
  pdfRecordDeleted: 'Запись удалена. После сохранения звук исчезнет и из файла.',
} as const satisfies Record<keyof typeof zh, string>
