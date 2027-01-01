import type { WorkTexts } from './en'

export const es: WorkTexts = {
  note: {
    started: 'Documentos que se empezaron a escribir: {count}',
    made: 'Documento creado: {name}',
    madeAsHwpx: 'Documento creado: {name}. No se pudo crear como .hwp, así que está en .hwpx.',
    asking: 'Preguntas sobre {name}: {count}',
    stopped: 'Documentos detenidos: {count}',
    stoppedCannot:
      'Documentos detenidos porque no se pueden modificar en su estado actual: {count}',
    allMade: 'Todos los documentos nuevos están listos: {count}',
    startedChanging: 'Documentos que se empezaron a modificar: {count}',
    changed: 'Partes modificadas en {name}: {count}',
    leftAsWritten: 'Partes de {name} que habías editado y se dejaron como estaban: {count}',
    nothingToChange: 'No había nada que cambiar en {name}.',
    allChanged: 'Todos los documentos están modificados: {count}',
    allDone: 'Todos los documentos están listos: {count}',
    waitsUnsaved: '{name} tiene cambios sin guardar. La IA espera a que los guardes.',
    waitsHeld: 'Otro programa tiene abierto {name}. La IA espera a que se cierre.',
    waitsDetached:
      '{name} está abierto en una ventana aparte. La IA espera a que se cierre esa ventana.',
    waitsAiBusy:
      'Una IA está respondiendo en la pestaña de {name}. Este trabajo espera a que termine.',
    waitsRecovery:
      'Hay contenido por recuperar en {name}. Abre el documento y decide qué hacer con él, y la IA continuará.',
    waitsSameDocument: '{name} espera a que termine otro trabajo en el mismo documento.',
    answerFailed: 'No se pudo escribir la respuesta final.',
    reflectOne: 'Incorporar los cambios de {name}',
    reflectMany: 'Incorporar los cambios de los archivos de origen: {count}',
  },
  shell: {
    closingMessage: 'Algunos documentos aún no están terminados.',
    closingDetail:
      'Documentos pendientes: {count}. Si cierras ahora, se detienen, y podrás reanudarlos la próxima vez que abras la aplicación.',
    stopAndClose: 'Detener y cerrar',
    keepWriting: 'Seguir trabajando',
    notifyAsking: 'Hay preguntas sobre {name}.',
    notifyStopped: 'Se detuvo: {names}',
    notifyFinished: 'Todos los documentos nuevos están listos: {names}',
    notifyDone: 'Todos los documentos están listos: {names}',
    moreNames: '{names} y {count} más',
  },
}
