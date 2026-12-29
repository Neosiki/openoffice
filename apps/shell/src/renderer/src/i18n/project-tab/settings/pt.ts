import type { en } from './en'

export const pt = {
  title: 'Configurações',
  general: 'Geral',
  folder: 'Pasta',
  switches: 'O que a IA lê e guarda',
  gone: 'Este projeto não está mais na lista. Você pode adicionar a pasta dele de novo em Início, em Projetos.',
  list: 'Lista de projetos',

  homeOld: '{count, plural, one {# conteúdo antigo} other {# conteúdos antigos}}',
  homeToConfirm: '{count, plural, one {# documento} other {# documentos}} a verificar',
} satisfies Record<keyof typeof en, string>
