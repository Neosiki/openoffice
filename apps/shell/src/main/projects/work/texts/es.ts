import type { WorkTexts } from './en'

export const es: WorkTexts = {
  note: {
    started: 'Documentos que se empezaron a escribir: {count}',
    made: 'Documento creado: {name}',
    madeAsHwpx: 'Documento creado: {name}. No se pudo crear como .hwp, así que está en .hwpx.',
    asking: 'Preguntas sobre {name}: {count}',
    stopped: 'Documentos detenidos: {count}',
    allMade: 'Todos los documentos nuevos están listos: {count}',
    answerFailed: 'No se pudo escribir la respuesta final.',
  },
  shell: {
    closingMessage: 'La IA todavía está escribiendo documentos.',
    closingDetail:
      'Documentos pendientes: {count}. Si cierras ahora, se detienen, y podrás reanudarlos la próxima vez que abras la aplicación.',
    stopAndClose: 'Detener y cerrar',
    keepWriting: 'Seguir escribiendo',
    notifyAsking: 'Hay preguntas sobre {name}.',
    notifyStopped: 'Se detuvo: {names}',
    notifyFinished: 'Todos los documentos nuevos están listos: {names}',
    moreNames: '{names} y {count} más',
  },
}
