import type { en } from './en'

export const nl = {
  title: 'Projectchat',
  open: 'Projectchat uitklappen',
  collapse: 'Projectchat inklappen',
  folderGone:
    'De projectmap is niet gevonden, dus er is niets verzonden. Heb je de map verplaatst, kies dan de nieuwe locatie bij Instellingen.',
} satisfies Record<keyof typeof en, string>
