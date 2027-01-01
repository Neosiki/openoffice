import type { en } from './en'

export const ru = {
  tabMark: 'Здесь есть что посмотреть',

  homeAsking: '{count, plural, one {# вопрос} few {# вопроса} many {# вопросов}}',
  homeStopped: 'Остановлено: {count}',
  homeMade:
    '{count, plural, one {# новый документ} few {# новых документа} many {# новых документов}}',
  homeWriting: 'В работе: {count}',
} satisfies Record<keyof typeof en, string>
