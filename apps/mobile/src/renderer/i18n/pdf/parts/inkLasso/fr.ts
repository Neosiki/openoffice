import type { zh } from './zh'

export const fr = {
  pdfInkLassoHint: 'Entourez au stylet ce que vous voulez sélectionner',
  pdfInkLassoMenu: 'Écriture sélectionnée',
  pdfInkLassoFrame: 'Sélection, faites glisser pour déplacer',
  pdfInkLassoResize: 'Redimensionner',
  pdfInkLassoRotate: 'Faire pivoter',
  pdfInkLassoCopy: 'Copier',
  pdfInkLassoCut: 'Couper',
  pdfInkLassoPaste: 'Coller',
  pdfInkLassoDelete: 'Supprimer',
  pdfInkLassoCopied: 'Copié',
  pdfInkLassoHasReplies: 'Une écriture avec des réponses peut seulement être déplacée ou supprimée en entier',
} as const satisfies Record<keyof typeof zh, string>
