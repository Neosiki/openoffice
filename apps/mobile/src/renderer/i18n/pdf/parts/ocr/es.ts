import type { zh } from './zh'

export const es = {
  pdfOcrOffer: 'Hay páginas escaneadas',
  pdfOcrStart: 'Reconocer texto',
  pdfOcrPreparing: 'Buscando páginas por leer…',
  pdfOcrReading: 'Leyendo texto… (página {page} de {total})',
  pdfOcrStop: 'Detener',
  pdfOcrStopped: 'Se detuvo tras leer {done} de {total} páginas',
  pdfOcrResume: 'Continuar',
  pdfOcrRetry: 'Reintentar',
  pdfOcrProtected:
    'En un documento protegido con contraseña no se reconoce el texto de las páginas escaneadas. Sí funciona en una copia desbloqueada con «{tool}» de las herramientas PDF.',
  pdfOcrClose: 'Cerrar aviso',
  pdfOcrMenu: 'Reconocer texto de páginas escaneadas',
  pdfOcrDone: 'Se ha leído todo el texto. Ya puedes buscarlo y copiarlo.',
  pdfOcrDoneFailed: 'Se ha leído el texto, pero algunas páginas no se pudieron leer: {pages}',
  pdfOcrNoText: 'No se encontró texto en las páginas escaneadas.',
  pdfOcrAllText: 'No quedan páginas por reconocer.',
  pdfOcrNotSaved: 'El documento se guardó, pero el texto reconocido no se pudo añadir al archivo.',
  pdfOcrGettingModel: 'Preparando el modelo de reconocimiento de texto (solo la primera vez)…',
} as const satisfies Record<keyof typeof zh, string>
