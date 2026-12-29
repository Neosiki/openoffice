import type { en } from './en'

export const it = {
  title: 'Impostazioni',
  general: 'Generale',
  folder: 'Cartella',
  switches: 'Che cosa l’IA legge e ricorda',
  gone: 'Questo progetto non è più nell’elenco. Puoi aggiungere di nuovo la sua cartella dalla Pagina iniziale, sotto Progetti.',
  list: 'Elenco dei progetti',

  homeOld: '{count, plural, one {# contenuto vecchio} other {# contenuti vecchi}}',
  homeToConfirm: '{count, plural, one {# documento} other {# documenti}} da controllare',
} satisfies Record<keyof typeof en, string>
