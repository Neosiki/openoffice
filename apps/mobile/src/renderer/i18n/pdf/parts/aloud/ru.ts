import type { zh } from './zh'

export const ru = {
  pdfAloudMenu: 'Прочитать вслух',
  pdfAloudPrevious: 'Предыдущее предложение',
  pdfAloudNext: 'Следующее предложение',
  pdfAloudPlay: 'Читать',
  pdfAloudPause: 'Пауза',
  pdfAloudVoice: 'Голос',
  pdfAloudVoiceNumber: 'Голос {n} ({language})',
  pdfAloudClose: 'Закрыть чтение вслух',
  pdfAloudNoText: 'Нет текста для чтения.',
  pdfAloudNoVoice:
    'Нет голоса для этого языка ({language}). Загрузите его в настройках телефона в разделе синтеза речи.',
  pdfAloudNoEngine: 'На этом телефоне нет синтеза речи. Проверьте настройки телефона.',
  pdfAloudRecording: 'Во время записи чтение вслух недоступно.',
  pdfAloudFailed: 'Не удалось прочитать вслух. Попробуйте ещё раз.',
} as const satisfies Record<keyof typeof zh, string>
