import type { en } from './en'

export const es = {
  title: 'Encargar trabajo',

  lineStarted:
    '{count, plural, one {Se empezó a escribir # documento.} other {Se empezaron a escribir # documentos.}}',
  lineMade: 'Documento creado: {name}.',
  lineMadeAsHwpx:
    'Documento creado: {name}. No se pudo crear como .hwp, así que es un archivo .hwpx.',
  lineAsking: '{count, plural, one {Hay # pregunta} other {Hay # preguntas}} sobre {name}.',
  lineStopped: '{count, plural, one {Se detuvo # documento} other {Se detuvieron # documentos}}.',
  lineStoppedWhy:
    '{count, plural, one {Se detuvo # documento} other {Se detuvieron # documentos}}. Motivo: {why}.',
  lineAllMade:
    '{count, plural, one {El documento nuevo está listo.} other {Los # documentos nuevos están listos.}}',
  lineAnswerFailed: 'No se pudo escribir la respuesta final.',
  lineGone: 'No se encontró {name}. Puede que se haya eliminado, renombrado o movido.',

  ruleTitle: '¿Agregar esto a las instrucciones?',
  ruleAddress: 'Contiene una dirección web. Comprueba que lo pediste tú.',
  ruleTake: 'Agregar',
  ruleDismiss: 'No agregar',
  ruleTaken: 'Agregado',
  ruleDismissed: 'No agregado',

  ownTalkAi: 'En este proyecto, el chat está configurado para usar {name}.',
  ownWriteAi: 'En este proyecto, los documentos están configurados para escribirse con {name}.',

  draftOffer: 'Crear borrador con IA',
  draftOfferLead:
    'Este proyecto todavía no tiene instrucciones. La IA puede preparar un borrador a partir de tus documentos.',
  draftTitle: 'Borrador de las instrucciones',
  draftLead:
    'La IA lee el principio de los documentos que elijas y propone frases sobre cómo trabajas en este proyecto. Después eliges cuáles agregar.',
  draftPicked: 'Elegidos: {count} de {most} como máximo',
  draftMake: 'Crear borrador',
  draftAbout: '¿Qué trabajo haces en este proyecto?',
  draftAboutLead:
    'No hay ningún documento que la IA pueda leer. Describe el trabajo y ella partirá de ahí.',
  draftAboutHint: 'Por ejemplo: un taller cada primavera, con un aviso y un informe',
  draftRunning:
    'Leyendo {count, plural, one {# documento} other {# documentos}} y buscando frases…',
  draftRunningAbout: 'Escribiendo frases a partir de tu descripción…',
  draftGoesOn: 'Continúa aunque salgas de esta pantalla.',
  draftUnread: 'No se pudieron leer los documentos elegidos',
  draftFilesGone: 'Los documentos elegidos no se pueden leer ahora. Elige otros.',
  draftNoTools:
    'El modelo de IA elegido no puede crear un borrador. Elige otra IA en Configuración.',
  draftOtherFiles: 'Elegir otros documentos',
  rulesTitle: 'Frases para las instrucciones',
  rulesLead:
    '{count, plural, one {Encontradas en # documento.} other {Encontradas en # documentos.}} Elige las que quieras agregar y corrígelas si hace falta.',
  rulesLeadAbout:
    'Escritas a partir de tu descripción. Elige las que quieras agregar y corrígelas si hace falta.',
  rulesNone: 'No se encontró ninguna frase que sirva como instrucción.',
  ruleFromMore: '{names} y {count} más',
  ruleLeftOut: 'Sin elegir porque contiene una dirección web',
  ruleHolds: 'Contiene una dirección web',
  ruleField: 'Frase',
  ruleInvalid: 'Escribe una sola frase de {most} caracteres como máximo.',
  ruleOpen: 'Estás cambiando una frase. Termina o cancela ese cambio primero.',
  rulesFoot: 'Puedes cambiarlas cuando quieras en Configuración, en Instrucciones.',
  rulesAdd: 'Agregar {count, plural, one {# frase} other {# frases}}',
  rulesAdded:
    '{count, plural, one {Se agregó # frase} other {Se agregaron # frases}} a las instrucciones.',

  whenWriting: 'Al escribir documentos',
  ask: 'Mostrar el plan antes de empezar',
  askHint: 'Muestra cómo se repartió el trabajo y espera a que pulses [Empezar].',
  cap: 'Documentos a la vez',
  capHint: 'Automático depende de la memoria libre del PC.',
  capAuto: 'Automático',
  capUpTo: 'Hasta {count}',
  awake: 'Evitar que el PC se suspenda mientras se escribe',
  awakeHint: 'La pantalla sí puede apagarse.',
  notify: 'Avisar al terminar o si hay alguna pregunta',
  notifyHint: 'Solo cuando GenOffice no está en primer plano.',
  settingFailed: 'No se pudo guardar el cambio. Todo queda como estaba.',

  ais: 'IA que se usa',
  talkAi: 'Chat',
  talkAiHint: 'Reparte el trabajo y responde.',
  talkAiApp: 'La IA elegida en Configuración',
  writeAi: 'Escritura de documentos',
  writeAiHint: 'Escribe los documentos que encargas.',
  writeAiSame: 'La misma que en el chat',
  aiCannotWrite: '{name} · no puede crear documentos',
  writeAiNoTools: 'Este modelo no puede crear documentos. Elige otra IA.',
  aiUnusable:
    'Esta IA no se puede usar ahora. Conéctala o elige otra. Nunca se sustituye por sí sola.',
  bothCompanies: 'El contenido de los documentos se envía a las dos empresas: {names}.',
  alwaysAsks: 'Con {name} siempre se muestra el plan y se escribe un solo documento a la vez.',
} satisfies Record<keyof typeof en, string>
