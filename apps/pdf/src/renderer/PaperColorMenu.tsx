import { useEffect, useRef, useState } from 'react'
import { useDismissablePopover } from '@genoffice/ui'
import { IconPaperColor, RbCaret } from './icons'
import type { TFunc } from './i18n/locale'
import {
  PAPER_COLOR_KEY,
  PAPER_COLORS,
  loadPaperColor,
  parsePaperColor,
  savePaperColor,
} from './view-config'
import type { PaperColor } from './view-config'

const LABELS = { white: 'paperWhite', cream: 'paperCream', dark: 'paperDark' } as const

/** The remembered paper color; a choice made in another open PDF arrives here too. */
export function usePaperColor(): [PaperColor, (color: PaperColor) => void] {
  const [paper, setPaper] = useState(loadPaperColor)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PAPER_COLOR_KEY) setPaper(parsePaperColor(e.newValue))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const choose = (color: PaperColor) => {
    setPaper(color)
    savePaperColor(color)
  }
  return [paper, choose]
}

/** View tab: the color of the paper the pages are read on. */
export function PaperColorMenu({
  paper,
  onChange,
  t,
}: {
  paper: PaperColor
  onChange: (color: PaperColor) => void
  t: TFunc
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  useDismissablePopover(open, () => setOpen(false), {
    inside: () => [wrapRef.current],
    escape: true,
  })
  return (
    <div className="rb-drop-wrap" ref={wrapRef}>
      <button
        className={`rb-big${paper !== 'white' || open ? ' active' : ''}`}
        data-tip={t('paperColor')}
        data-action="paper-color"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="rb-big-icon">
          <IconPaperColor />
          <RbCaret />
        </span>
        <span>{t('paperColor')}</span>
      </button>
      {open && (
        <div className="rb-drop rb-menu" role="group" aria-label={t('paperColor')}>
          {PAPER_COLORS.map((color) => (
            <button
              key={color}
              className={`pdf-paper-choice${paper === color ? ' active' : ''}`}
              data-paper={color}
              aria-pressed={paper === color}
              onClick={() => {
                onChange(color)
                setOpen(false)
              }}
            >
              <span className="pdf-paper-swatch" data-paper={color} aria-hidden="true" />
              {t(LABELS[color])}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
