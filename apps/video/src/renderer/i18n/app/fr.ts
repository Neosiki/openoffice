import type { zh } from './zh'

export const fr = {
  appName: 'Vidéo',
  untitled: 'Nouvelle vidéo',
  loading: 'Ouverture de l’éditeur vidéo…',
  failEditor: 'L’éditeur vidéo n’a pas pu démarrer.',
  btnRetry: 'Réessayer',
  menuOpenProject: 'Ouvrir un projet vidéo…',
  menuExport: 'Exporter en MP4…',
  exportFailed: 'Échec de l’export : {error}',
  exporting: 'Export en cours… {percent} %',
  exportDone: 'Enregistré sous {name}.',
  exportShow: 'Afficher dans le dossier',
  btnCancel: 'Annuler',
  btnClose: 'Fermer',
} satisfies Record<keyof typeof zh, string>
