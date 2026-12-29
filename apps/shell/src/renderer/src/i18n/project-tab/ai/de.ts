import type { en } from './en'

export const de = {
  title: 'Projektchat',
  open: 'Projektchat ausklappen',
  collapse: 'Projektchat einklappen',
  folderGone:
    'Der Projektordner wurde nicht gefunden, daher wurde nichts gesendet. Wenn Sie ihn verschoben haben, wählen Sie in den Einstellungen den neuen Ort.',
} satisfies Record<keyof typeof en, string>
