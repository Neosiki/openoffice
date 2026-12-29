import type { en } from './en'

export const cs = {
  title: 'Konverzace projektu',
  open: 'Rozbalit konverzaci projektu',
  collapse: 'Sbalit konverzaci projektu',
  folderGone:
    'Složka projektu nebyla nalezena, proto se nic neodeslalo. Pokud jste ji přesunuli, vyberte nové umístění v Nastavení.',
} satisfies Record<keyof typeof en, string>
