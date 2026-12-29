import type { zh } from './zh'

export const en = {
  scanBookTabSource: 'Book',
  scanBookKindLabel: 'Processing type',
  scanBookKindDocument: 'Document',
  scanBookKindBook: 'Book',
  scanBookLayoutLabel: 'Page layout',
  scanBookLayoutSingle: 'Single page',
  scanBookLayoutSpread: 'Two pages',
  scanBookOrderLabel: 'Spread order',
  scanBookOrderLeftFirst: 'Left first',
  scanBookOrderRightFirst: 'Right first',
  scanBookFingerTitle: 'Finger removal',
  scanBookFingerHint: 'Removes fingers pressing near the page edges.',
  scanBookSplitHandleTop: 'Top split line handle',
  scanBookSplitHandleCenter: 'Center split line handle',
  scanBookSplitHandleBottom: 'Bottom split line handle',
  scanBookErrPermissionDenied:
    'Camera permission is required. Please allow camera access in device settings.',
  scanBookScope: 'Applies to pages {a} and {b}, which come from this picture.',
  scanBookApply: 'Apply',
  scanSplitCenter: 'Center line',
} as const satisfies Record<keyof typeof zh, string>
