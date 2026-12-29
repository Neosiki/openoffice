import type { zh } from './zh'

export const nl = {
  scanBookTabSource: 'Boek',
  scanBookKindLabel: 'Verwerkingstype',
  scanBookKindDocument: 'Document',
  scanBookKindBook: 'Boek',
  scanBookLayoutLabel: 'Pagina-indeling',
  scanBookLayoutSingle: 'Eén pagina',
  scanBookLayoutSpread: 'Twee pagina’s',
  scanBookOrderLabel: 'Paginavolgorde',
  scanBookOrderLeftFirst: 'Links eerst',
  scanBookOrderRightFirst: 'Rechts eerst',
  scanBookFingerTitle: 'Vingers verwijderen',
  scanBookFingerHint: 'Verwijdert vingers langs de randen van de pagina.',
  scanBookSplitHandleTop: 'Bovenste handvat scheidingslijn',
  scanBookSplitHandleCenter: 'Middelste handvat scheidingslijn',
  scanBookSplitHandleBottom: 'Onderste handvat scheidingslijn',
  scanBookErrPermissionDenied:
    'Cameratoestemming vereist. Sta cameratoegang toe in de apparaatinstellingen.',
  scanBookScope: 'Geldt voor pagina’s {a} en {b}, die van deze foto komen.',
  scanBookApply: 'Toepassen',
  scanSplitCenter: 'Lijn centreren',
} as const satisfies Record<keyof typeof zh, string>
