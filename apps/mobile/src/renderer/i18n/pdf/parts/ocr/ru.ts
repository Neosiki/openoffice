import type { zh } from './zh'

export const ru = {
  pdfOcrOffer: 'Есть отсканированные страницы',
  pdfOcrStart: 'Распознать текст',
  pdfOcrPreparing: 'Поиск страниц для распознавания…',
  pdfOcrReading: 'Чтение текста… (страница {page} из {total})',
  pdfOcrStop: 'Остановить',
  pdfOcrStopped: 'Остановлено: прочитано страниц {done} из {total}',
  pdfOcrResume: 'Продолжить',
  pdfOcrRetry: 'Повторить',
  pdfOcrProtected:
    'В документе с паролем текст отсканированных страниц не распознаётся. Это можно сделать в копии, разблокированной с помощью «{tool}» в инструментах PDF.',
  pdfOcrClose: 'Закрыть уведомление',
  pdfOcrMenu: 'Распознать текст на сканах',
  pdfOcrDone: 'Весь текст прочитан. Теперь его можно искать и копировать.',
  pdfOcrDoneFailed: 'Текст прочитан, но некоторые страницы прочитать не удалось: {pages}',
  pdfOcrNoText: 'На отсканированных страницах текст не найден.',
  pdfOcrAllText: 'Страниц для распознавания больше нет.',
  pdfOcrNotSaved: 'Документ сохранён, но распознанный текст не удалось добавить в файл.',
  pdfOcrGettingModel: 'Подготовка модели распознавания текста (нужна один раз)…',
} as const satisfies Record<keyof typeof zh, string>
