import type { zh } from './zh'

export const pl = {
  scanBookTabSource: 'Książka',
  scanBookKindLabel: 'Typ przetwarzania',
  scanBookKindDocument: 'Dokument',
  scanBookKindBook: 'Książka',
  scanBookLayoutLabel: 'Układ stron',
  scanBookLayoutSingle: 'Jedna strona',
  scanBookLayoutSpread: 'Dwie strony',
  scanBookOrderLabel: 'Kolejność stron',
  scanBookOrderLeftFirst: 'Najpierw lewa',
  scanBookOrderRightFirst: 'Najpierw prawa',
  scanBookFingerTitle: 'Usuwanie palców',
  scanBookFingerHint: 'Usuwa palce przytrzymujące krawędzie strony.',
  scanBookSplitHandleTop: 'Górny uchwyt linii podziału',
  scanBookSplitHandleCenter: 'Środkowy uchwyt linii podziału',
  scanBookSplitHandleBottom: 'Dolny uchwyt linii podziału',
  scanBookErrPermissionDenied:
    'Wymagane uprawnienie aparatu. Zezwól na dostęp w ustawieniach urządzenia.',
  scanBookScope: 'Dotyczy stron {a} i {b}, które pochodzą z tego zdjęcia.',
  scanBookApply: 'Zastosuj',
  scanSplitCenter: 'Wyśrodkuj linię',
} as const satisfies Record<keyof typeof zh, string>
