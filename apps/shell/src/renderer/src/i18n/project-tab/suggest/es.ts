import type { en } from './en'

export const es = {
  title: 'Valores que se repiten en los documentos',
  titleCount: 'Valores que se repiten en los documentos: {count}',
  lead: 'Agrégalos al contenido común y, cuando cambies uno, la aplicación encontrará los lugares por unificar. Se encontraron en este PC.',
  reading: 'Revisando los documentos…',
  none: 'No hay ningún otro valor que se repita en varios documentos.',
  take: 'Incluir «{name}»',
  name: 'Nombre para {value}',
  used: '{documents, plural, one {# documento} other {# documentos}}, {places, plural, one {# lugar} other {# lugares}}',
  link: 'Igual que «{label}» en {file}. Vincúlalos y la aplicación te avisará cuando cambie esa celda.',
  dismiss: 'No volver a mostrar',
  dismissed: '«{name}» no se volverá a mostrar.',
  more: 'Mostrar {count} más',
  textHint: 'El texto, como un lugar, puedes agregarlo tú.',
  cancel: 'Cancelar',
  add: 'Agregar {count, plural, one {# valor} other {# valores}}',
} satisfies Record<keyof typeof en, string>
