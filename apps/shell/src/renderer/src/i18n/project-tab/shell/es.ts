import type { en } from './en'

export const es = {
  settings: 'Configuración',
  back: 'Volver a los documentos',
  readFailed: 'No se pudo leer este proyecto.',
  tryAgain: 'Reintentar',
  newer:
    'El contenido común se escribió con una versión más reciente de GenOffice. Aquí puedes verlo. Para cambiarlo, actualiza la aplicación.',
  unwritable:
    'No se puede escribir en esta carpeta, así que no se pueden cambiar el contenido común ni las listas de documentos.',
  failedMissing: 'No se pudo hacer: ese elemento ya no existe.',
  failedUnwritable: 'No se guardó: no se puede escribir en esta carpeta.',
  failedNewer:
    'No se guardó: el contenido común se escribió con una versión más reciente de GenOffice.',
  failedFull: 'No cabe más contenido común. Quita antes algo que no uses.',
  failed: 'No funcionó. Inténtalo de nuevo.',
} satisfies Record<keyof typeof en, string>
