import type { zh } from './zh'

export const fr = {
  scanBookTabSource: 'Livre',
  scanBookKindLabel: 'Type de traitement',
  scanBookKindDocument: 'Document',
  scanBookKindBook: 'Livre',
  scanBookLayoutLabel: 'Disposition',
  scanBookLayoutSingle: 'Une page',
  scanBookLayoutSpread: 'Deux pages',
  scanBookOrderLabel: 'Ordre des pages',
  scanBookOrderLeftFirst: 'Gauche en premier',
  scanBookOrderRightFirst: 'Droite en premier',
  scanBookFingerTitle: 'Effacer les doigts',
  scanBookFingerHint: 'Supprime les doigts appuyés près des bords de la page.',
  scanBookSplitHandleTop: 'Poignée supérieure de séparation',
  scanBookSplitHandleCenter: 'Poignée centrale de séparation',
  scanBookSplitHandleBottom: 'Poignée inférieure de séparation',
  scanBookErrPermissionDenied:
    'Autorisation de la caméra requise. Veuillez autoriser l’accès dans les réglages de l’appareil.',
  scanBookScope: 'S’applique aux pages {a} et {b}, issues de cette photo.',
  scanBookApply: 'Appliquer',
  scanSplitCenter: 'Centrer la ligne',
} as const satisfies Record<keyof typeof zh, string>
