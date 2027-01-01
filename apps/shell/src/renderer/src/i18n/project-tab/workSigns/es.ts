import type { en } from './en'

export const es = {
  tabMark: 'Hay algo que ver',

  homeAsking: '{count, plural, one {# pregunta} other {# preguntas}}',
  homeStopped: '{count, plural, one {# detenido} other {# detenidos}}',
  homeMade: '{count, plural, one {# documento nuevo} other {# documentos nuevos}}',
  homeWriting: '{count} en curso',
} satisfies Record<keyof typeof en, string>
