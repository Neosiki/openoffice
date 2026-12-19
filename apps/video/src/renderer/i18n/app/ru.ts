import type { zh } from './zh'

export const ru = {
  appName: 'Видео',
  untitled: 'Новое видео',
  loading: 'Открывается видеоредактор…',
  failEditor: 'Не удалось запустить видеоредактор.',
  btnRetry: 'Повторить',
  menuOpenProject: 'Открыть видеопроект…',
  menuExport: 'Экспорт в MP4…',
  exportFailed: 'Не удалось экспортировать: {error}',
  exporting: 'Экспорт… {percent} %',
  exportDone: 'Сохранено как {name}.',
  exportShow: 'Показать в папке',
  btnCancel: 'Отмена',
  btnClose: 'Закрыть',
} satisfies Record<keyof typeof zh, string>
