import type { en } from './en'

export const pl = {
  title: 'Czat projektu',
  open: 'Rozwiń czat projektu',
  collapse: 'Zwiń czat projektu',
  folderGone:
    'Nie znaleziono folderu projektu, więc nic nie wysłano. Jeśli go przeniesiono, wybierz nowe miejsce w Ustawieniach.',
} satisfies Record<keyof typeof en, string>
