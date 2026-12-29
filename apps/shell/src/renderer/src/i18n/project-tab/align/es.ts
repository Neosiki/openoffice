import type { en } from './en'

export const es = {
  title: 'Lugares por unificar',
  titleCount: 'Lugares por unificar: {count}',
  lead: 'El contenido común cambió y en estos lugares sigue el antiguo. Cada documento conserva su forma de escribirlo.',
  reading: 'Buscando lugares por unificar…',

  short: '¿Cómo hay que abreviarlo ahora en lugar de «{short}»?',
  shortSave: 'Usar',

  tickDocument: 'Todos los lugares seguros de {name}',
  places: '{count, plural, one {# lugar} other {# lugares}}',
  picked: '{picked} de {count, plural, one {# lugar} other {# lugares}}',
  openNote:
    'Este documento está abierto. Al unificarlo se borran su historial de deshacer y lo que estabas escribiendo en el panel de IA.',
  openNoteNoAi: 'Este documento está abierto. Al unificarlo se borra su historial de deshacer.',
  tracked:
    'Este documento tiene activado el control de cambios o le quedan cambios registrados. Lo que cambia la aplicación no se registra, así que no hay nada marcado hasta que lo marques tú.',
  becomes: 'pasa a ser',
  keep: 'Dejar como está',
  released: 'Se desmarcó porque no se puede cambiar junto con el lugar que marcaste.',

  near: 'Texto parecido',
  nearLead:
    'Puede ser contenido antiguo, pero no está escrito de una forma que la aplicación conozca. No lo toca.',
  nearMore: 'y {count, plural, one {# lugar más} other {# lugares más}}',
  manual: 'Para cambiar a mano',
  kept: '{count, plural, one {# lugar se deja como está} other {# lugares se dejan como están}}',
  keptAgain: 'Volver a mostrar',
  unread: 'Documentos que no se pudieron leer',
  references:
    '{count, plural, one {# documento de referencia también tiene} other {# documentos de referencia también tienen}} contenido antiguo (no se cambia).',

  local: 'Se busca y se cambia en este PC. No gasta uso de la IA.',
  localNoAi: 'Se busca y se cambia en este PC.',
  willKeep:
    '{count, plural, one {El # lugar seguro que desmarcaste se dejará como está y no contará más como antiguo} other {Los # lugares seguros que desmarcaste se dejarán como están y no contarán más como antiguos}}.',
  later: 'Más tarde',
  align: 'Unificar {count, plural, one {# lugar} other {# lugares}}',
  aligning: 'Unificando…',

  busy: 'Todavía se está unificando otra cosa. Inténtalo de nuevo en un momento.',
  stale:
    'El contenido común cambió mientras tanto, así que se volvieron a buscar los lugares. Revísalos y pulsa otra vez el botón.',
  broken: 'Algo falló al unificar. Abajo está lo que queda ahora.',

  done: 'Unificados: {done}',
  doneSome: 'Unificados: {done}, sin unificar: {failed}',
  changed: '{count, plural, one {# lugar unificado} other {# lugares unificados}}',
  notAligned: 'Sin unificar',
  changedSince: 'El documento cambió mientras tanto, así que se volvieron a buscar sus lugares.',
  stuck:
    'El archivo está unificado, pero la pestaña abierta sigue mostrando el texto antiguo. Ciérrala y ábrelo de nuevo.',
  left: 'Sigue antiguo: {list}.',
  leftAt: '{where} ({count, plural, one {# lugar} other {# lugares}})',
  leftMore: '{count, plural, one {# lugar más} other {# lugares más}}',

  lookingAgain: 'Buscando lo que queda…',
  lookFailed: 'No se pudo buscar lo que queda.',
  closing:
    '{places, plural, one {Se unificó # lugar} other {Se unificaron # lugares}} en {documents, plural, one {# documento} other {# documentos}} que preparas.',
  noneLeft: 'No queda contenido antiguo en las formas de escribir que la aplicación conoce.',
  noneLeftHere:
    'En este documento no queda contenido antiguo en las formas de escribir que la aplicación conoce.',
  noneLeftOf:
    '{names}: no queda contenido antiguo en las formas de escribir que la aplicación conoce.',
  notLooked:
    'No se buscan expresiones contadas, como «hace dos semanas», ni el texto de las imágenes.',
  remaining: 'Lo que queda: {list}.',
  remainingOld: '{count, plural, one {# contenido antiguo} other {# contenidos antiguos}}',
  remainingCheck: '{count, plural, one {# lugar} other {# lugares}} por decidir',
  remainingNear: '{count, plural, one {# texto parecido} other {# textos parecidos}}',
  remainingManual: '{count, plural, one {# lugar} other {# lugares}} para cambiar a mano',
  remainingKept:
    '{count, plural, one {# lugar dejado como está} other {# lugares dejados como están}}',
  remainingUnread: '{count, plural, one {# documento} other {# documentos}} sin poder leer',

  slideNumber: 'Diapositiva {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Cuerpo',
  areaTable: 'Tabla',
  areaHeader: 'Encabezado',
  areaFooter: 'Pie de página',
  areaFootnote: 'Nota al pie',
  areaEndnote: 'Nota al final',
  areaTextbox: 'Cuadro de texto',
  areaComment: 'Comentario',
  areaSlide: 'Diapositiva',
  areaNotes: 'Notas',
  areaMaster: 'Patrón de diapositivas',
  areaChart: 'Gráfico',
  areaCell: 'Celda',
  areaSheetHeader: 'Encabezado o pie de página',
  areaSheetName: 'Nombre de hoja',
  areaFormula: 'Fórmula',
  areaField: 'Campo',
  areaTopic: 'Tema',
  areaTopicNote: 'Nota del tema',
  areaCode: 'Código',
  areaFileName: 'Nombre de archivo',
  areaOther: 'Otro lugar',

  whyOtherYearWord:
    'Delante hay palabras como «el año pasado», así que puede tratarse de otro año.',
  whyOtherYearNearby: 'En el mismo párrafo aparece otro año.',
  whyTwoDigitYear: 'El año solo tiene dos cifras, así que quizá no sea una fecha.',
  whyNoWeekday: 'No hay un día de la semana al lado, así que quizá no sea una fecha.',
  whyWrongWeekday: 'El día de la semana que hay al lado no corresponde a esa fecha.',
  whyUnknownWeekday: 'El día de la semana que hay al lado no se puede reescribir. Revísalo tú.',
  whyDayMonthOrder: 'No está claro qué número es el día y cuál el mes.',
  whyNoMeridiem: 'No está claro si es por la mañana o por la tarde.',
  whyRange: 'Es un lado de un intervalo que quizá deje de cuadrar.',
  whyBareNumber: 'Es un número sin moneda, así que quizá no sea un importe.',
  whyInexact: 'El importe nuevo no sale exacto en esta unidad.',
  whyPartOfWord: 'Puede ser parte de otra palabra.',
  whyNoShort: 'El valor nuevo no tiene forma abreviada, así que aquí va el texto completo.',
  whySameAsOther: 'Coincide con el valor actual de: {names}.',
  whyTwoItems:
    'Esto lo cambia como «{name}». El mismo valor antiguo se usaba para «{names}», así que solo puedes elegir uno.',
  whyRepeatedColumn:
    'La misma fecha se repite en esta columna, como en un libro de cuentas o un cuadro de turnos.',
  whyNumberCell: 'Puede que otras celdas calculen con este número.',
  whyKeptBefore: 'Ya habías dejado este lugar como está.',

  manualFormula: 'Forma parte de una fórmula.',
  manualSheetName: 'Es el nombre de una hoja.',
  manualAutoDate: 'Es una fecha que el programa pone por sí solo.',
  manualField: 'Forma parte de un campo.',
  manualChartData: 'Viene de los datos de un gráfico.',
  manualCode: 'Está en código o en una parte de la página que no se muestra.',
  manualEncoding: 'El archivo no está guardado como UTF-8.',
  manualFormat: 'La aplicación no modifica archivos de este formato.',
  manualFileName: 'Está en el nombre del archivo.',
} satisfies Record<keyof typeof en, string>
