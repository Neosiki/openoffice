import type { zh } from './zh'

export const es = {
  pdfWordsTurn: 'Convertir en texto',
  pdfWordsToText: 'A texto',
  pdfWordsCorrect: 'Aquí puede corregir las letras equivocadas.',
  pdfWordsNothing: 'No se pudo leer la escritura. Puede escribir el texto.',
  pdfWordsBox: 'Convertir en cuadro de texto',
  pdfWordsCopy: 'Copiar solo el texto',
  pdfWordsCopied: 'Texto copiado',
  pdfWordsCopyFailed: 'No se pudo copiar el texto',
  pdfWordsReading: 'Leyendo la escritura a mano',
  pdfWordsReadFailed: 'No se pudo leer la escritura a mano. Inténtelo de nuevo.',
  pdfWordsTitle: 'Reconocimiento de escritura',
  pdfWordsAbout:
    'Para convertir la escritura a mano en texto o buscarla, hay que descargar una vez los datos de reconocimiento (unos 20 MB). Después funciona sin internet.',
  pdfWordsStays: 'Lo que escribe se lee solo en este dispositivo y no se envía a ningún sitio.',
  pdfWordsMlKit:
    'En Android, Google ML Kit envía a Google datos de uso como información del dispositivo, versión de la aplicación y códigos de error.',
  pdfWordsWifi: 'Descargar solo con Wi‑Fi',
  pdfWordsGet: 'Descargar',
  pdfWordsGetting: 'Descargando los datos de reconocimiento',
  pdfWordsGettingOn: 'La descarga continúa aunque cierre esto.',
  pdfWordsReady: 'Datos de reconocimiento de escritura descargados',
  pdfWordsOffline: 'No hay conexión a internet. Conéctese y vuelva a descargar.',
  pdfWordsNoWifi:
    'No hay Wi‑Fi. Conéctese a una red Wi‑Fi o desactive el interruptor de arriba y vuelva a descargar.',
  pdfWordsNoSpace: 'No hay espacio suficiente. Libere espacio y vuelva a descargar.',
  pdfWordsNotHere: 'Este dispositivo no puede leer escritura a mano.',
  pdfWordsFailed:
    'No se pudieron descargar los datos de reconocimiento. Inténtelo de nuevo en un momento.',
  pdfWordsFind: 'Buscar también en la escritura',
  pdfWordsFindClose: 'No sugerir la búsqueda en la escritura',
  pdfWordsHit: 'Escritura',
} as const satisfies Record<keyof typeof zh, string>
