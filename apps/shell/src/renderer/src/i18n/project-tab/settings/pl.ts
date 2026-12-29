import type { en } from './en'

export const pl = {
  title: 'Ustawienia',
  general: 'Ogólne',
  folder: 'Folder',
  switches: 'Co AI czyta i zapamiętuje',
  gone: 'Tego projektu nie ma już na liście. Jego folder można dodać ponownie na karcie Start, w sekcji Projekty.',
  list: 'Lista projektów',

  homeOld: '{count, plural, one {# stare miejsce} few {# stare miejsca} many {# starych miejsc}}',
  homeToConfirm:
    '{count, plural, one {# dokument} few {# dokumenty} many {# dokumentów}} do sprawdzenia',
} satisfies Record<keyof typeof en, string>
