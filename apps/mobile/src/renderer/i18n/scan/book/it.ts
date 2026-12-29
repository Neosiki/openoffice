import type { zh } from './zh'

export const it = {
  scanBookTabSource: 'Libro',
  scanBookKindLabel: 'Tipo di elaborazione',
  scanBookKindDocument: 'Documento',
  scanBookKindBook: 'Libro',
  scanBookLayoutLabel: 'Layout pagina',
  scanBookLayoutSingle: 'Pagina singola',
  scanBookLayoutSpread: 'Due pagine',
  scanBookOrderLabel: 'Ordine pagine',
  scanBookOrderLeftFirst: 'Prima sinistra',
  scanBookOrderRightFirst: 'Prima destra',
  scanBookFingerTitle: 'Rimozione dita',
  scanBookFingerHint: 'Rimuove le dita vicino ai bordi della pagina.',
  scanBookSplitHandleTop: 'Maniglia superiore della divisione',
  scanBookSplitHandleCenter: 'Maniglia centrale della divisione',
  scanBookSplitHandleBottom: 'Maniglia inferiore della divisione',
  scanBookErrPermissionDenied:
    'Autorizzazione fotocamera richiesta. Consenti l’accesso nelle impostazioni del dispositivo.',
  scanBookScope: 'Si applica alle pagine {a} e {b}, ricavate da questa foto.',
  scanBookApply: 'Applica',
  scanSplitCenter: 'Centra linea',
} as const satisfies Record<keyof typeof zh, string>
