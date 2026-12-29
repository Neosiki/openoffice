import type { zh } from './zh'

export const fr = {
  pdfMarksTitle: 'Sommaire et signets',
  pdfMarksPages: 'Pages',
  pdfMarksContents: 'Sommaire',
  pdfMarksBookmarks: 'Signets',
  pdfMarksToggle: 'Signet sur cette page',
  pdfMarksAdd: 'Ajouter un signet ici',
  pdfMarksNone: 'Aucun signet pour l’instant',
  pdfMarksReading: 'Lecture des signets…',
  pdfMarksReadFailed: 'Impossible de lire les signets de ce fichier',
  pdfMarksName: 'Nom',
  pdfMarksMore: 'Plus d’options pour {title}',
  pdfMarksEdit: 'Modifier le sommaire',
  pdfMarksAddHere: 'Ajouter cette page au sommaire',
  pdfMarksPointHere: 'Faire pointer vers cette page',
  pdfMarksDeeper: 'Descendre d’un niveau',
  pdfMarksHigher: 'Remonter d’un niveau',
  pdfMarksInsertBelow: 'Insérer en dessous',
  pdfMarksMove: 'Déplacer {title}',
  pdfMarksFixed:
    'Ce sommaire ne peut pas être modifié : certaines entrées ouvrent une adresse web ou effectuent une autre action',
} as const satisfies Record<keyof typeof zh, string>
