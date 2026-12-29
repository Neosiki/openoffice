import type { en } from './en'

export const it = {
  title: 'Chat del progetto',
  open: 'Espandi la chat del progetto',
  collapse: 'Comprimi la chat del progetto',
  folderGone:
    'La cartella del progetto non è stata trovata, quindi non è stato inviato nulla. Se l’hai spostata, scegli la nuova posizione in Impostazioni.',
} satisfies Record<keyof typeof en, string>
