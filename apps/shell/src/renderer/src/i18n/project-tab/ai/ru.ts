import type { en } from './en'

export const ru = {
  title: 'Чат проекта',
  open: 'Развернуть чат проекта',
  collapse: 'Свернуть чат проекта',
  folderGone:
    'Папка проекта не найдена, поэтому ничего не отправлено. Если вы её переместили, выберите новое место в настройках.',
} satisfies Record<keyof typeof en, string>
