import type { en } from './en'

export const es = {
  title: 'Configuración',
  general: 'General',
  folder: 'Carpeta',
  switches: 'Lo que la IA lee y guarda',
  gone: 'Este proyecto ya no está en la lista. Puedes volver a agregar su carpeta en Inicio, en Proyectos.',
  list: 'Lista de proyectos',

  homeOld: '{count, plural, one {# contenido antiguo} other {# contenidos antiguos}}',
  homeToConfirm: '{count, plural, one {# documento} other {# documentos}} por revisar',
} satisfies Record<keyof typeof en, string>
