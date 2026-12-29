import type { zh } from './zh'

export const en = {
  pdfRecordTool: 'Record',
  pdfRecordHint: 'What you write keeps its time',
  pdfRecordPause: 'Pause',
  pdfRecordFinish: 'Finish',
  pdfRecordBusy: 'A voice note is being recorded. Finish that recording first.',
  pdfRecordAdded: 'The recording is in the document · {time}, {size}',
  pdfRecordFailed:
    'The recording could not be put into the document. It is under “Unsaved recordings” on the home screen.',
  pdfRecordListen: 'Listen to the recording',
  pdfRecordList: 'Recordings',
  pdfRecordMore: 'More for {name}',
  pdfRecordDeleted: 'The recording is deleted. Once you save, its sound is gone from the file.',
} as const satisfies Record<keyof typeof zh, string>
