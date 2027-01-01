import type { en } from './en'

export const es = {
  toEdit: '{count, plural, one {# documento por modificar} other {# documentos por modificar}}',
  toEditLead: 'Se guarda una copia de antes. Después puedes revisar cada documento y volver atrás.',
  noneToEdit: 'No queda ningún documento por modificar.',
  copiedFrom: 'Copia modificada de {name}. El formato, las tablas y las imágenes quedan igual',
  copyLead:
    'El documento copiado no se modifica. Si tu material no dice nada sobre un pasaje antiguo, la IA pregunta en vez de dejarlo.',
  way: 'Forma de crearlo',
  wayCopy: 'Modificar una copia',
  wayNew: 'Escribir desde cero',
  cannot:
    '{count, plural, one {# documento que no se modifica} other {# documentos que no se modifican}}',
  cannotLead: 'Cuando lo hayas arreglado en el documento, pídelo de nuevo.',
  cannotCopy: 'No se puede modificar una copia. {why}',
  moveUp: 'Mover a los documentos que preparas',
  notMoved: 'No se pudo mover el documento. Inténtalo de nuevo.',
  planChanged:
    'No se empezó nada porque hay un documento que ya no se puede modificar. Mira el motivo abajo y empieza de nuevo.',
  planEmpty: 'Hay un plan sin ningún documento que se pueda empezar.',
  askAlways: 'Antes de modificar documentos que ya tienes, siempre se muestra el plan.',
  orderEdit: 'Orden de modificación',
  orderBoth: 'Orden de escritura y modificación',
  turnHint: 'Termina un documento y luego pasa al siguiente.',
  oneAtATime: 'Esta conexión trabaja en un solo documento a la vez.',

  runsTurn: 'Se modifican uno tras otro.',
  runsTogether: 'Se modifican a la vez.',
  runsOne: 'Se está modificando uno.',
  runsTurnBoth: 'Se escriben y modifican uno tras otro.',
  runsTogetherBoth: 'Se escriben y modifican a la vez.',
  held: '{count, plural, one {# documento espera} other {# documentos esperan}}.',
  doneStay: 'Los documentos terminados se conservan.',

  editing: 'La IA lo está modificando',
  stepThinking: 'Preparándose',
  stepWriting: 'Modificando el documento',
  stepBuilding: 'Poniendo los cambios en el documento',
  stopPerson: 'Se detuvo mientras se modificaba',
  stopClosed: 'La aplicación se cerró mientras se modificaba',
  stopNoDocument: 'La IA terminó sin modificar el documento',

  startUnsaved: 'Tiene cambios sin guardar. Empieza cuando lo guardes',
  startHeld: 'Word u otro programa lo tiene abierto. Empieza cuando se cierre',
  startDetached: 'Está abierto en una ventana aparte. Empieza cuando cierres esa ventana',
  startAiBusy: 'Una IA está respondiendo en la pestaña de este documento. Empieza cuando termine',
  startRecovery: 'Hay contenido por recuperar. Empieza cuando abras el documento y decidas',
  startSameDocument: 'Empieza cuando termine otro trabajo en este documento',
  putUnsaved: 'Los cambios están listos. Se ponen cuando guardes el documento',
  putHeld: 'Los cambios están listos. Se ponen cuando Word u otro programa cierre el documento',
  putDetached: 'Los cambios están listos. Se ponen cuando cierres la ventana aparte',
  putAiBusy: 'Los cambios están listos. Se ponen cuando la IA de su pestaña termine de responder',
  putRecovery:
    'Los cambios están listos. Se ponen cuando abras el documento y decidas qué recuperar',
  putSameDocument:
    'Los cambios están listos. Se ponen cuando termine otro trabajo en este documento',

  nothingToChange: 'No había nada que modificar',
  leftAsYours:
    '{count, plural, one {# lugar que editaste tú quedó como estaba} other {# lugares que editaste tú quedaron como estaban}}',
  leftPlaces: '{count, plural, one {# lugar sin poner} other {# lugares sin poner}}',
  madeCopied: 'Hecho a partir de una copia de {name}',

  referenceLead:
    'Al unificar, nunca se modifican. La IA solo los modifica cuando pulsas [Empezar] en un plan.',
  sourceChanged: '{name} cambió después',
  sourcesChanged: '{count, plural, one {# fuente cambió} other {# fuentes cambiaron}} después',
  keepAsIs: 'Dejar como está',
  reflect: 'Actualizar',

  byAi: 'Modificado por la IA: {summary}',
  revertNote: 'Solo este documento vuelve a como estaba. Los demás quedan igual.',
  added: 'añadido:',
  removed: 'eliminado:',
  emptyRow: 'Se añadió una fila vacía',
  left: 'Sin poner',
  leftOf: 'Sin poner: {summary}',
  leftTitle: 'Sin poner en {name}: {count}',
  leftNow: 'Ahora:',
  leftWanted: 'Escrito por la IA:',
  leftRemove: 'La IA quería borrar este texto.',
  take: 'Usar el texto de la IA',
  takeRemove: 'Borrar este texto',
  copy: 'Copiar texto',
  copied: 'El texto está copiado.',
  notCopied: 'No se pudo copiar el texto.',
  leftNote:
    'Editaste y guardaste estos lugares mientras tanto, así que quedan como los escribiste. «Revisión terminada» también vacía esta lista.',
  leftByHand: 'Si la aplicación no encuentra dónde va un texto, cópialo y ponlo tú.',
  taken: 'El texto de la IA ya está en el documento.',
  takenRemove: 'Se borró el texto.',
  notTaken: 'No se pudo modificar.',
  readsAnew:
    'El texto de ese lugar cambió mientras tanto, así que no se puso nada. La lista muestra cómo está ahora.',
  nothingToTake: 'Ya no hay nada que poner ahí.',

  lineStarted:
    '{count, plural, one {Se empezó a modificar # documento.} other {Se empezaron a modificar # documentos.}}',
  lineStartedBoth:
    '{count, plural, one {Se empezó a trabajar en # documento.} other {Se empezó a trabajar en # documentos.}}',
  lineAll:
    '{count, plural, one {El documento está modificado.} other {Los # documentos están modificados.}}',
  lineAllBoth:
    '{count, plural, one {El documento está listo.} other {Los # documentos están listos.}}',
  lineChanged: '{count, plural, one {Se cambió # lugar} other {Se cambiaron # lugares}} en {name}.',
  lineLeft:
    'En {name}, {count, plural, one {# lugar que editaste tú quedó como estaba.} other {# lugares que editaste tú quedaron como estaban.}}',
  lineLeftToo:
    '{count, plural, one {# lugar que editaste tú quedó como estaba.} other {# lugares que editaste tú quedaron como estaban.}}',
  lineNothing: 'No había nada que cambiar en {name}.',
  lineUnsaved: '{name} tiene cambios sin guardar. La IA espera a que los guardes.',
  lineHeld: 'Otro programa tiene abierto {name}. La IA espera a que se cierre.',
  lineDetached:
    '{name} está abierto en una ventana aparte. La IA espera a que se cierre esa ventana.',
  lineAiBusy:
    'Una IA está respondiendo en la pestaña de {name}. Este trabajo espera a que termine.',
  lineRecovery:
    'Hay contenido por recuperar en {name}. Abre el documento y decide qué hacer con él, y la IA continuará.',
  lineSameDocument: '{name} espera a que termine otro trabajo en el mismo documento.',

  tabChanging:
    'La IA está modificando este documento. Puedes seguir escribiendo. Si hay algo sin guardar, los cambios esperan a que guardes.',
  tabReady: 'Los cambios de la IA están listos. Se ponen cuando guardes.',
  tabChanged:
    'La IA cambió {count, plural, one {# lugar} other {# lugares}} y volvió a abrir el documento. El historial de deshacer se perdió, pero aquí puedes volver atrás.',
  tabNoneChanged:
    '{count, plural, one {# lugar quedó como lo escribiste tú.} other {# lugares quedaron como los escribiste tú.}} No se modificó nada más.',
  tabCheck: 'Ver los lugares cambiados',
  tabCheckLeft: 'Ver estos lugares',
  tabLine: 'Documento que modifica la IA',
} satisfies Record<keyof typeof en, string>
