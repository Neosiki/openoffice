import type { en } from './en'

export const es = {
  changed: 'Cambiaste «{name}» a {value}.',
  changedMore:
    'Cambiaste «{name}» a {value} y {count, plural, one {# valor más} other {# valores más}}.',
  left: 'En «{project}», {documents, plural, one {# documento más conserva} other {# documentos más conservan}} el contenido antiguo en {places, plural, one {# lugar} other {# lugares}}.',
  linkDiffers: 'No coincide con «{label}» en {file}.',
  linkDiffersFile: 'No coincide con lo que hay en {file}.',
  align: 'Ver lugares por unificar',
  keep: 'Solo en este documento',
  openFile: 'Abrir {file}',
  close: 'Cerrar',
  line: 'Contenido común modificado en este documento',
  reach: 'Pulsa {key} para ir a este aviso.',
} satisfies Record<keyof typeof en, string>
