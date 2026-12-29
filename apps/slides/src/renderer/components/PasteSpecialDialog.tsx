/**
 * Paste ▾ Paste Special…: the formats the clipboard can be pasted as, the plain paste's own first.
 */
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/locale'
import { PASTE_FORMAT_LABEL, type PasteFormat } from '../paste-special'
import { DialogCard } from './dialog-parts'

export function PasteSpecialDialog({
  formats,
  onPaste,
  onClose,
}: {
  formats: PasteFormat[]
  onPaste: (format: PasteFormat) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [picked, setPicked] = useState(formats[0]!)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => list.current?.focus(), [])

  return (
    <DialogCard
      title={t('ribbonPasteSpecialTitle')}
      onClose={onClose}
      onOk={() => onPaste(picked)}
      ok={t('ribbonPaste')}
    >
      <div
        className="dlg-list"
        role="listbox"
        aria-label={t('ribbonPasteSpecialAs')}
        tabIndex={0}
        ref={list}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          const next = formats[formats.indexOf(picked) + step]
          if (step) {
            e.preventDefault()
            if (next) setPicked(next)
          } else if (e.key === 'Enter') onPaste(picked)
        }}
      >
        {formats.map((format) => (
          <div
            key={format}
            role="option"
            aria-selected={format === picked}
            onClick={() => setPicked(format)}
            onDoubleClick={() => onPaste(format)}
          >
            {t(PASTE_FORMAT_LABEL[format])}
          </div>
        ))}
      </div>
    </DialogCard>
  )
}
