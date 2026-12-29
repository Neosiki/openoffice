import type { zh } from './zh'

export const ru = {
  scanPaperLabel: 'Размер бумаги',
  scanPaperImageSize: 'Размер изображения',
  scanQualityLabel: 'Качество',
  scanQualityOriginal: 'Исходное',
  scanQualityBalanced: 'Обычное',
  scanQualityCompact: 'Маленькое',
  scanRecentNamesLabel: 'Недавние названия',
  scanCopyAllText: 'Копировать весь текст',
  scanCopiedTextToast: 'Текст со всех страниц скопирован.',
  scanAskAi: 'Спросить ИИ',
  scanDeleteAfterExportConfirm: 'Экспорт завершён. Удалить этот набор?',
  scanDeleteAfterExportDelete: 'Удалить',
  scanDeleteAfterExportKeep: 'Оставить',
  scanErrStorageFull: 'Недостаточно места в хранилище. Набор остался сохранённым.',
  scanErrCopyFailed: 'Не удалось скопировать текст.',
  scanMakeFile: 'Создать файл',
  scanSizeAbout: 'Около {size}',
  scanResultKeep: 'Ещё не сохранено. Сохраните файл или поделитесь им, чтобы он остался.',
  scanOcrModelLoading:
    'Загружается модель распознавания текста. Оставайтесь в сети и повторите попытку чуть позже.',
} as const satisfies Record<keyof typeof zh, string>
