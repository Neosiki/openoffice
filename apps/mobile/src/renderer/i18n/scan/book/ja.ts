import type { zh } from './zh'

export const ja = {
  scanBookTabSource: '本の設定',
  scanBookKindLabel: '処理の種類',
  scanBookKindDocument: '文書',
  scanBookKindBook: '本',
  scanBookLayoutLabel: 'ページ配置',
  scanBookLayoutSingle: '1ページ',
  scanBookLayoutSpread: '見開き2ページ',
  scanBookOrderLabel: '見開きの順序',
  scanBookOrderLeftFirst: '左ページから',
  scanBookOrderRightFirst: '右ページから',
  scanBookFingerTitle: '指の除去',
  scanBookFingerHint: 'ページ端を押さえている指を消します。',
  scanBookSplitHandleTop: '上側の分割線ハンドル',
  scanBookSplitHandleCenter: '中央の分割線ハンドル',
  scanBookSplitHandleBottom: '下側の分割線ハンドル',
  scanBookErrPermissionDenied:
    'カメラ権限が必要です。端末の設定でカメラへのアクセスを許可してください。',
  scanBookScope: 'この写真から作られた{a}ページと{b}ページの両方に適用されます。',
  scanBookApply: '適用',
  scanSplitCenter: '線を中央へ',
} as const satisfies Record<keyof typeof zh, string>
