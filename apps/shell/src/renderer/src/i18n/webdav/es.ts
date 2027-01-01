import type { zh } from './zh'

export const es = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'Conecta un servidor WebDAV (como Nextcloud o un NAS Synology) para abrir sus archivos aquí. Al guardar, los cambios vuelven al servidor.',
  webdavNoServers: 'Aún no hay servidores conectados.',
  webdavAdd: 'Añadir un servidor',
  webdavFieldName: 'Nombre',
  webdavFieldUrl: 'Dirección del servidor',
  webdavFieldUser: 'Nombre de usuario',
  webdavFieldPassword: 'Contraseña o contraseña de aplicación',
  webdavUserHint: 'Deja el usuario vacío si el servidor no pide iniciar sesión.',
  webdavInsecureWarn:
    'Es una conexión HTTP sin cifrar. La contraseña y los archivos viajan legibles por la red.',
  webdavInsecureConfirm: 'Entiendo el riesgo y quiero usar HTTP',
  webdavSave: 'Conectar',
  webdavCancel: 'Cancelar',
  webdavChecking: 'Comprobando la conexión…',
  webdavRemove: 'Quitar servidor',
  webdavRemoveConfirm:
    '¿Quitar la conexión con este servidor de este PC? Los archivos del servidor no se borran.',
  webdavRemoveYes: 'Quitar',
  webdavRemoveKept:
    '{count} copias de archivos se quedan en este PC (cambios sin subir o aún abiertas), en: {folder}. No se volverán a enviar a ninguna parte.',
  webdavNeedPassword: 'Este PC no pudo guardar la contraseña cifrada. Vuelve a introducirla.',
  webdavPasswordRefused: 'El servidor rechazó la contraseña guardada. Introduce la nueva.',
  webdavNotPersisted:
    'Este PC no puede guardar la contraseña cifrada, así que tendrás que introducirla de nuevo al cerrar la aplicación.',
  webdavPrivacy:
    'La contraseña se queda en este PC, cifrada por el sistema. Los archivos solo viajan entre este PC y el servidor que indicaste, al abrirlos o guardarlos.',
  webdavEmptyTitle: 'No hay ningún servidor WebDAV conectado',
  webdavEmptyBody:
    'Añade un servidor en Ajustes → Integraciones y luego explora y abre sus archivos aquí.',
  webdavOpenSettings: 'Abrir Ajustes',
  webdavRoot: 'Raíz',
  webdavFolderEmpty: 'Esta carpeta está vacía.',
  webdavLoading: 'Cargando…',
  webdavRefresh: 'Actualizar',
  webdavUnsupported: 'La aplicación no puede abrir este formato',
  webdavOpening: 'Abriendo…',
  webdavServer: 'Servidor',
  webdavErrUrl:
    'Esa dirección no es válida. Escribe la dirección completa, empezando por https:// o http://.',
  webdavErrInsecure: 'Marca la confirmación antes de usar una conexión HTTP sin cifrar.',
  webdavErrAuth:
    'El servidor rechazó el inicio de sesión. Revisa el usuario y la contraseña (muchos servicios piden una contraseña de aplicación).',
  webdavErrNotFound: 'Esa carpeta o ese archivo no está en el servidor.',
  webdavErrForbidden: 'Esta cuenta no tiene permiso para hacer eso.',
  webdavErrNetwork: 'No se puede acceder al servidor. Revisa la dirección y tu red.',
  webdavErrCertificate:
    'Este PC no confía en el certificado del servidor, por lo que no se conectó. Si tu NAS firmó su propio certificado, usa uno de confianza o registra ese certificado en este PC.',
  webdavCertTitle: 'Este PC no confía en el certificado de este servidor y aún no se ha conectado.',
  webdavCertNormal: 'Es habitual en un NAS que firmó su propio certificado.',
  webdavCertBody:
    'Compara la huella de abajo con la que muestra la pantalla de tu NAS y confía solo si coinciden. Tu contraseña no se ha enviado.',
  webdavCertFingerprint: 'Huella (SHA-256)',
  webdavCertIssuer: 'Emitido por',
  webdavCertExpires: 'Caduca',
  webdavCertTrust: 'Confiar en este certificado y conectar',
  webdavCertChanged:
    'El certificado del servidor no es el que aceptaste antes. Si no lo has cambiado, alguien podría estar interceptando la conexión: no confíes en él.',
  webdavCertTrusted: 'Se conecta con el certificado que comprobaste.',
  webdavErrCertificateOpen:
    'Este PC no confía en el certificado del servidor, por lo que no se conectó. Revisa el certificado en Ajustes → Integraciones.',
  webdavErrLimit: 'Puedes conectar hasta 10 servidores.',
  webdavErrTooLarge: 'El archivo es demasiado grande para abrirlo.',
  webdavErrRateLimit: 'El servidor pide que lo intentes más tarde.',
  webdavErrLocked: 'Otra persona ha bloqueado el archivo.',
  webdavErrDisk: 'No se pudo guardar el archivo en este PC.',
} satisfies Record<keyof typeof zh, string>
