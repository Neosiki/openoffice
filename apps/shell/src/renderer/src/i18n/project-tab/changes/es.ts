import type { en } from './en'

export const es = {
  title: 'Lugares cambiados en {name}',
  titleCount: 'Lugares cambiados en {name}: {count}',
  lead: 'La aplicación guardó una copia de antes de cada cambio, así que puedes volver atrás incluso después de cerrar el documento. «Revisión terminada» borra las copias. De todos modos se borran a los 30 días.',
  reading: 'Leyendo los lugares cambiados…',
  none: 'No hay lugares cambiados por revisar.',
  changedTo: 'pasó a ser',

  revertNote: 'El contenido común conserva su valor.',
  openNote:
    'Este documento está abierto. Se volverá a abrir y se perderán su historial de deshacer y lo que estabas escribiendo en el panel de IA.',
  openNoteNoAi:
    'Este documento está abierto. Se volverá a abrir y se perderá su historial de deshacer.',
  revert: 'Volver atrás',
  ask: 'También se perderá lo que se editó después.',
  askNo: 'Cancelar',
  reverted: 'El documento volvió a como estaba antes del cambio.',
  revertedAt: 'Vuelto atrás: {when}.',
  undo: 'Deshacer la vuelta atrás',
  undone: 'Los cambios están de nuevo en el documento.',
  stuck:
    'El archivo cambió, pero la pestaña abierta sigue mostrando el texto antiguo. Ciérrala y ábrelo de nuevo.',

  gone: 'No se encontró el archivo. Puede que haya cambiado de nombre. Puedes guardar la copia de antes del último cambio.',
  exportCopy: 'Guardar la copia como…',
  exportFailed: 'No se pudo guardar ahí. Elige otro nombre que no sea el de un archivo abierto.',

  notReverted: 'No se pudo volver atrás.',
  notUndone: 'No se pudo deshacer la vuelta atrás.',
  whyPassword: 'El documento tiene contraseña, así que no se puede volver atrás.',
  whyNoCopy: 'No se pudo leer o crear la copia.',
  whyChangedSince: 'El documento se guardó mientras tanto. Míralo e inténtalo de nuevo.',
  nothing: 'Ya no hay nada que deshacer.',

  confirm: 'Revisión terminada',
} satisfies Record<keyof typeof en, string>
