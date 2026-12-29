import type { en } from './en'

export const pt = {
  changed: 'Você alterou “{name}” para {value}.',
  changedMore:
    'Você alterou “{name}” para {value} e {count, plural, one {mais # valor} other {mais # valores}}.',
  left: 'Em “{project}”, {documents, plural, one {# outro documento ainda tem} other {# outros documentos ainda têm}} o conteúdo antigo em {places, plural, one {# lugar} other {# lugares}}.',
  linkDiffers: 'É diferente de “{label}” em {file}.',
  linkDiffersFile: 'É diferente do que está em {file}.',
  align: 'Ver lugares a uniformizar',
  keep: 'Só neste documento',
  openFile: 'Abrir {file}',
  close: 'Fechar',
  line: 'Conteúdo comum alterado neste documento',
  reach: 'Pressione {key} para ir a este aviso.',
} satisfies Record<keyof typeof en, string>
