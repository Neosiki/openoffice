import type { zh } from './zh'

export const ru = {
  pdfMarksTitle: 'Оглавление и закладки',
  pdfMarksPages: 'Страницы',
  pdfMarksContents: 'Оглавление',
  pdfMarksBookmarks: 'Закладки',
  pdfMarksToggle: 'Закладка на этой странице',
  pdfMarksAdd: 'Добавить закладку здесь',
  pdfMarksNone: 'Закладок пока нет',
  pdfMarksReading: 'Чтение закладок…',
  pdfMarksReadFailed: 'Не удалось прочитать закладки этого файла',
  pdfMarksName: 'Название',
  pdfMarksMore: 'Ещё для «{title}»',
  pdfMarksEdit: 'Изменить оглавление',
  pdfMarksAddHere: 'Добавить эту страницу в оглавление',
  pdfMarksPointHere: 'Направить на эту страницу',
  pdfMarksDeeper: 'На уровень глубже',
  pdfMarksHigher: 'На уровень выше',
  pdfMarksInsertBelow: 'Вставить ниже',
  pdfMarksMove: 'Переместить «{title}»',
  pdfMarksFixed:
    'Это оглавление нельзя изменить: некоторые пункты открывают веб-адрес или выполняют другое действие',
} as const satisfies Record<keyof typeof zh, string>
