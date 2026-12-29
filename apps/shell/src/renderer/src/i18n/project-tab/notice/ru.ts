import type { en } from './en'

export const ru = {
  changed: 'Вы изменили «{name}», новое значение: {value}.',
  changedMore:
    'Вы изменили «{name}», новое значение: {value}. Изменено ещё {count, plural, one {# значение} few {# значения} many {# значений}}.',
  left: 'В проекте «{project}» старые данные остались ещё в {documents, plural, one {# документе} few {# документах} many {# документах}} ({places, plural, one {# место} few {# места} many {# мест}}).',
  linkDiffers: 'Это не совпадает с «{label}» в {file}.',
  linkDiffersFile: 'Это не совпадает с {file}.',
  align: 'Показать места для обновления',
  keep: 'Только в этом документе',
  openFile: 'Открыть {file}',
  close: 'Закрыть',
  line: 'Общие данные, изменённые в этом документе',
  reach: 'Нажмите {key}, чтобы перейти к этому сообщению.',
} satisfies Record<keyof typeof en, string>
