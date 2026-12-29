import type { en } from './en'

export const ru = {
  title: 'Настройки',
  general: 'Общие',
  folder: 'Папка',
  switches: 'Что ИИ читает и запоминает',
  gone: 'Этого проекта больше нет в списке. Его папку можно снова добавить на вкладке «Главная» в разделе «Проекты».',
  list: 'Список проектов',

  homeOld: '{count, plural, one {# старое место} few {# старых места} many {# старых мест}}',
  homeToConfirm:
    'Проверить {count, plural, one {# документ} few {# документа} many {# документов}}',
} satisfies Record<keyof typeof en, string>
