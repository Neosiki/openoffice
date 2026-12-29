import type { zh } from './zh'

export const es = {
  driveTitle: 'Google Drive',
  drivePick: 'Elegir de Google Drive',
  driveSearch: 'Buscar en los archivos elegidos',
  driveEmpty: 'Aún no hay archivos. Haz clic en «Elegir de Google Drive» para seleccionar algunos.',
  driveNoMatches: 'No hay archivos que coincidan.',
  driveLoadMore: 'Mostrar más',
  driveGoogle: 'Formato de Google',
  driveReadOnly: 'Solo lectura',
  driveUnsupported: 'Esta aplicación no puede abrir este tipo de archivo.',
  driveErrNotConnected: 'Google Drive está desconectado. Vuelve a conectarlo en Configuración.',
  driveErrNotFound: 'No se encontró el archivo. Se eliminó o esta cuenta no puede verlo.',
  driveErrForbidden: 'Esta cuenta no tiene permiso para descargar este archivo.',
  driveErrTooLarge: 'El archivo es demasiado grande para abrirlo.',
  driveErrRateLimit: 'Google está frenando las solicitudes por un momento. Inténtalo en breve.',
  driveErrNetwork: 'No se pudo contactar con Google Drive. Revisa tu conexión a internet.',
  driveFailDenied: 'No se conectó porque Google no lo permitió.',
  driveFailScope:
    'No se conectó porque no se marcó el acceso a Drive. Vuelve a conectar y marca la opción de Drive.',
  driveFailTraining: 'Primero marca la opción sobre el entrenamiento de modelos de arriba.',
  driveConnect: 'Conectar Google Drive',
  driveDisconnect: 'Desconectar',
  driveExpired:
    'Google terminó la conexión: se retiró el acceso o la sesión caducó. Vuelve a conectar.',
  driveAiAccess: 'Dejar que la IA busque y lea archivos en Drive',
  driveTrainingTitle: 'Antes de usar archivos de Drive con la IA',
  driveTrainingAck:
    'El entrenamiento de modelos está desactivado en las cuentas de IA que uso con archivos de Drive',
  driveAskChanged: '«{name}» se modificó en Google Drive después de que lo abrieras.',
  driveAskReadOnly: 'No puedes editar «{name}» en Google Drive.',
  driveAskGone: '«{name}» ya no está en Google Drive o esta cuenta no puede verlo.',
  driveOverwrite: 'Sobrescribirlo en Drive',
  driveCopy: 'Guardar una copia en Drive',
  driveCopySuffix: 'copia',
  driveSavedOffice:
    '«{name}» es un documento de Google, así que se dejó como estaba. Tus cambios se guardaron en Google Drive como «{copyName}».',
  driveSavedCopy: 'Tus cambios se guardaron en Google Drive como «{copyName}».',
  driveFreeAi:
    'Los archivos de Drive no se envían a una conexión de IA gratuita, que puede entrenar con ellos. Elige otra IA primero',
  driveSolarFree:
    'Mientras el consentimiento de uso de datos de Solar Free esté activado, los archivos de Google Drive no se le envían. Desactiva el consentimiento en Configuración → IA o elige otra IA',
  driveOffHint: 'Conéctalo para abrir y guardar los archivos que elijas',
  driveNote:
    'Aquí solo aparecen los archivos que elegiste en la ventana de Google. Al guardar, vuelven a Drive.',
  driveSaveOffice: 'se guarda como archivo de Office',
  driveWaiting: 'pendiente de subir',
  driveKeptHere: 'guardado solo en este dispositivo',
  driveAdded: 'Archivos añadidos a la lista: {count}',
  driveErrDisk: 'No se pudo guardar el archivo en este dispositivo.',
  driveNoPlay:
    'Este dispositivo no tiene los Servicios de Google Play, así que no se puede conectar.',
  driveDesc:
    'Abre y edita los archivos que elijas en Drive; al guardar, vuelven a Drive. La aplicación solo ve los archivos que eliges.',
  driveTrainingBody:
    'Google no permite enviar archivos de Drive a una IA que los use para entrenar sus modelos. Con un plan personal de ChatGPT, desactiva el entrenamiento en Configuración → Controles de datos → «Mejorar el modelo para todos». La IA que se usa con una clave de API no entrena de forma predeterminada. La IA gratuita nunca recibe archivos de Drive.',
  driveAiAccessDesc:
    'Solo lee los archivos que elegiste aquí, y lo que lee va a la IA que usas. No puede cambiarlos ni borrarlos.',
  driveConnection: 'Conexión',
  driveDisconnectNote:
    'Solo se desconecta este dispositivo; los demás siguen conectados. Para quitar todo el acceso de la aplicación, bórrala en las conexiones de terceros de tu cuenta de Google.',
  driveCopies: 'Copias en este dispositivo',
  driveCopiesHint: 'Los documentos aún sin subir se conservan',
  driveClear: 'Vaciar',
  driveChangedTitle: 'El archivo de Drive ha cambiado',
  driveAskDetail: 'Tus cambios están guardados en este dispositivo. ¿Qué hacemos en Drive?',
  driveKeep: 'Guardar solo en este dispositivo',
  driveUploadFailed:
    'No se pudo subir «{name}» a Google Drive. Tus cambios están guardados en este dispositivo y la aplicación volverá a intentarlo.',
  driveHelp1:
    'Ve a Ajustes → Google Drive y pulsa [Conectar Google Drive]. Antes confirma el punto sobre el entrenamiento de la IA.',
  driveHelp2:
    'En la pestaña de carpetas, abre Google Drive y pulsa [Elegir de Google Drive]: se abre la ventana de Google. La aplicación solo ve los archivos que elijas allí, y quedan en la lista para la próxima vez.',
  driveHelp3:
    'Al guardar también cambia el archivo de Drive. Sin internet, queda guardado en este dispositivo y la aplicación lo sube después. Si el archivo cambió en Drive después de abrirlo, pregunta antes de sobrescribirlo.',
  driveHelp4:
    'Los archivos de Documentos, Hojas de cálculo y Presentaciones de Google se abren como archivos de Office. Al guardar, el original queda igual y se crea un archivo de Office nuevo en Drive.',
} satisfies Record<keyof typeof zh, string>
