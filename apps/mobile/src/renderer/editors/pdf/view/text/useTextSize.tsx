// [가] on the floating row while the text shows without its pages, and its small window.
import { useMemo, useState, type ReactNode } from 'react'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import { usePdfLook } from '../look/lookPrefs'
import type { PdfWorkspaceContext } from '../startPdfDocument'
import { TextSizeSheet } from './TextSizeSheet'

export function useTextSize({ mode, lang, t }: PdfWorkspaceContext): {
  readonly viewTools?: readonly EditorQuickActionItem[]
  readonly stageExtras?: ReactNode
} {
  const shown = usePdfLook().view === 'text' && mode === 'view'
  const [open, setOpen] = useState(false)
  const viewTools = useMemo(
    (): EditorQuickActionItem[] => [
      {
        id: 'pdfTextSize',
        label: t('pdfTextSize'),
        icon: <span className="m-pdf-flow-letter">{t('pdfFlowLetter')}</span>,
        onPress: () => setOpen(true),
      },
    ],
    [t],
  )
  if (!shown) return {}
  return {
    viewTools,
    stageExtras: <TextSizeSheet open={open} lang={lang} t={t} onClose={() => setOpen(false)} />,
  }
}
