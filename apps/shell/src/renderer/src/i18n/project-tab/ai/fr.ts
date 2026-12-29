import type { en } from './en'

export const fr = {
  title: 'Conversation du projet',
  open: 'Déplier la conversation du projet',
  collapse: 'Replier la conversation du projet',
  folderGone:
    'Le dossier du projet est introuvable : rien n’a été envoyé. Si vous l’avez déplacé, choisissez son nouvel emplacement dans Paramètres.',
} satisfies Record<keyof typeof en, string>
