import type { en } from './en'

export const pt = {
  tabMark: 'Há algo para ver',

  homeAsking: '{count, plural, one {# pergunta} other {# perguntas}}',
  homeStopped: '{count, plural, one {# parado} other {# parados}}',
  homeMade: '{count, plural, one {# documento novo} other {# documentos novos}}',
  homeWriting: '{count} em andamento',
} satisfies Record<keyof typeof en, string>
