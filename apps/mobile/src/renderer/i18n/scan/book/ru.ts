import type { zh } from './zh'

export const ru = {
  scanBookTabSource: 'Книга',
  scanBookKindLabel: 'Тип обработки',
  scanBookKindDocument: 'Документ',
  scanBookKindBook: 'Книга',
  scanBookLayoutLabel: 'Макет страницы',
  scanBookLayoutSingle: 'Одна страница',
  scanBookLayoutSpread: 'Разворот',
  scanBookOrderLabel: 'Порядок страниц',
  scanBookOrderLeftFirst: 'Сначала левая',
  scanBookOrderRightFirst: 'Сначала правая',
  scanBookFingerTitle: 'Удаление пальцев',
  scanBookFingerHint: 'Убирает пальцы, придерживающие края страницы.',
  scanBookSplitHandleTop: 'Верхний маркер линии разделения',
  scanBookSplitHandleCenter: 'Центральный маркер линии разделения',
  scanBookSplitHandleBottom: 'Нижний маркер линии разделения',
  scanBookErrPermissionDenied:
    'Требуется доступ к камере. Разрешите доступ в настройках устройства.',
  scanBookScope: 'Применяется к стр. {a} и {b}, полученным из этого снимка.',
  scanBookApply: 'Применить',
  scanSplitCenter: 'Линию в центр',
} as const satisfies Record<keyof typeof zh, string>
