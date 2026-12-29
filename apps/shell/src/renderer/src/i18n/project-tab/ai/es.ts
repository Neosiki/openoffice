import type { en } from './en'

export const es = {
  title: 'Chat del proyecto',
  open: 'Desplegar el chat del proyecto',
  collapse: 'Plegar el chat del proyecto',
  folderGone:
    'No se encontró la carpeta del proyecto, así que no se envió nada. Si la moviste, elige su nueva ubicación en Configuración.',
} satisfies Record<keyof typeof en, string>
