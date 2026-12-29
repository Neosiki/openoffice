import type { zh } from './zh'

export const ru = {
  pdfFlowScanned: 'Это отсканированная страница без текста.',
  pdfFlowUnreadable: 'Текст этой страницы не удаётся правильно прочитать.',
  pdfFlowDoubtful: 'Порядок текста на этой странице может отличаться от исходного.',
  pdfFlowEmpty: 'Страница пуста.',
  pdfFlowShowPage: 'Показать страницу как есть',
  pdfFlowPicture: 'Изображение',
  pdfFlowTable: 'Таблица',
  pdfFlowLetter: 'А',
} as const satisfies Record<keyof typeof zh, string>
