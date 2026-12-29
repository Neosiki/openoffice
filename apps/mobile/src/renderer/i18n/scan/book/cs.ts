import type { zh } from './zh'

export const cs = {
  scanBookTabSource: 'Kniha',
  scanBookKindLabel: 'Typ zpracování',
  scanBookKindDocument: 'Dokument',
  scanBookKindBook: 'Kniha',
  scanBookLayoutLabel: 'Rozvržení stránek',
  scanBookLayoutSingle: 'Jedna stránka',
  scanBookLayoutSpread: 'Dvě stránky',
  scanBookOrderLabel: 'Pořadí stránek',
  scanBookOrderLeftFirst: 'Nejprve levá',
  scanBookOrderRightFirst: 'Nejprve pravá',
  scanBookFingerTitle: 'Odstranění prstů',
  scanBookFingerHint: 'Odstraní prsty přidržující okraje stránky.',
  scanBookSplitHandleTop: 'Horní úchyt dělicí čáry',
  scanBookSplitHandleCenter: 'Střední úchyt dělicí čáry',
  scanBookSplitHandleBottom: 'Dolní úchyt dělicí čáry',
  scanBookErrPermissionDenied:
    'Je vyžadováno oprávnění k fotoaparátu. Povolte přístup v nastavení zařízení.',
  scanBookScope: 'Platí pro stránky {a} a {b}, které pocházejí z této fotky.',
  scanBookApply: 'Použít',
  scanSplitCenter: 'Čáru na střed',
} as const satisfies Record<keyof typeof zh, string>
