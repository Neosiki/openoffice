import type { zh } from './zh'

export const pt = {
  scanBookTabSource: 'Livro',
  scanBookKindLabel: 'Tipo de processamento',
  scanBookKindDocument: 'Documento',
  scanBookKindBook: 'Livro',
  scanBookLayoutLabel: 'Layout da página',
  scanBookLayoutSingle: 'Uma página',
  scanBookLayoutSpread: 'Duas páginas',
  scanBookOrderLabel: 'Ordem das páginas',
  scanBookOrderLeftFirst: 'Esquerda primeiro',
  scanBookOrderRightFirst: 'Direita primeiro',
  scanBookFingerTitle: 'Remover dedos',
  scanBookFingerHint: 'Remove os dedos que seguram as bordas da página.',
  scanBookSplitHandleTop: 'Alça superior da linha divisória',
  scanBookSplitHandleCenter: 'Alça central da linha divisória',
  scanBookSplitHandleBottom: 'Alça inferior da linha divisória',
  scanBookErrPermissionDenied:
    'Permissão da câmera necessária. Permita o acesso nas configurações do dispositivo.',
  scanBookScope: 'Aplica-se às páginas {a} e {b}, que vêm desta foto.',
  scanBookApply: 'Aplicar',
  scanSplitCenter: 'Centralizar linha',
} as const satisfies Record<keyof typeof zh, string>
