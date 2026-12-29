import type { en } from './en'

export const es = {
  title: 'Cambiar el contenido común',
  lead: 'Solo cambia lo que esté marcado. Tus documentos se quedan como están hasta que los unifiques.',
  isNew: 'Nuevo:',
  becomes: 'pasa a ser',
  from: 'La IA lo leyó en {file}',
  changedSince: 'El valor actual cambió después de esta propuesta.',
  goneSince: 'Se quitó del contenido común después de la propuesta. Se agregaría de nuevo.',
  apply: 'Cambiar y ver lugares por unificar',
  add: 'Agregar al contenido común',
  dismiss: 'Descartar',

  applied: 'Aplicado',
  dismissed: 'Descartado',
  leftOut: 'Sin incluir',
  tickedOnly: 'Solo se aplicó lo que estaba marcado.',
  unknown: 'Esta propuesta solo se puede ver en el PC donde se hizo.',
} satisfies Record<keyof typeof en, string>
