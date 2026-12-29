import type { en } from './en'

export const pt = {
  title: 'Conversa do projeto',
  open: 'Expandir a conversa do projeto',
  collapse: 'Recolher a conversa do projeto',
  folderGone:
    'A pasta do projeto não foi encontrada, então nada foi enviado. Se você a moveu, escolha o novo local em Configurações.',
} satisfies Record<keyof typeof en, string>
