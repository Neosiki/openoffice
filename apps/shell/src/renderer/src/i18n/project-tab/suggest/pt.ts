import type { en } from './en'

export const pt = {
  title: 'Valores que se repetem nos documentos',
  titleCount: 'Valores que se repetem nos documentos: {count}',
  lead: 'Inclua-os no conteúdo comum e, quando você alterar um deles, o aplicativo encontra os lugares a uniformizar. Eles foram encontrados neste PC.',
  reading: 'Examinando os documentos…',
  none: 'Não há outro valor que se repita em vários documentos.',
  take: 'Incluir “{name}”',
  name: 'Nome para {value}',
  used: '{documents, plural, one {# documento} other {# documentos}}, {places, plural, one {# lugar} other {# lugares}}',
  link: 'Igual a “{label}” em {file}. Vincule os dois, e o aplicativo avisa quando essa célula mudar.',
  dismiss: 'Não mostrar mais',
  dismissed: '“{name}” não será mostrado de novo.',
  more: 'Mostrar mais {count}',
  textHint: 'Texto, como um local, você mesmo pode adicionar.',
  cancel: 'Cancelar',
  add: 'Adicionar {count, plural, one {# valor} other {# valores}}',
} satisfies Record<keyof typeof en, string>
