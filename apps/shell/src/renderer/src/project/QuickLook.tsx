import { lazy, Suspense, useEffect, useRef, useState, type ReactElement } from 'react'
import type { QuickLookPayload } from '../../../shared/quick-look-api'
import { useI18n } from '../locale'

const QuickLookView = lazy(() =>
  import('../quick-look/QuickLookView').then((m) => ({ default: m.QuickLookView })),
)

export interface QuickLookProps {
  /** the previewed document, a path on the disk */
  path: string
  /** the rows it can step through, in the order on screen */
  paths: readonly string[]
  onStep: (path: string) => void
  onOpen: (path: string) => void
  onClose: () => void
}

/** The preview over the page that home's file rows open with the space bar, with the same keys */
export function QuickLook(props: QuickLookProps): ReactElement {
  const { path, paths } = props
  const { lang } = useI18n()
  const [payload, setPayload] = useState<QuickLookPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [direction, setDirection] = useState<'up' | 'down' | 'none'>('none')
  const now = useRef(props)
  now.current = props

  useEffect(() => {
    let current = true
    setLoading(true)
    void window.aiOfficeQuickLookHome
      ?.preview(path)
      .then(
        (next) => {
          if (current) setPayload(next)
        },
        () => undefined,
      )
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [path])

  const step = (delta: -1 | 1): void => {
    const { path: from, paths: rows, onStep } = now.current
    const index = rows.indexOf(from)
    const next = index < 0 ? undefined : rows[index + delta]
    if (next === undefined) return
    setDirection(delta < 0 ? 'up' : 'down')
    onStep(next)
  }

  useEffect(() => {
    // before the page: the row under the preview still has the focus
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      const onButton = event.target instanceof Element && event.target.closest('.ql-overlay button')
      if (onButton && (event.key === ' ' || event.key === 'Enter')) return
      const { path: shown, onClose, onOpen } = now.current
      if (event.key === ' ' || event.key === 'Escape') onClose()
      else if (event.key === 'Enter') onOpen(shown)
      else if (event.key === 'ArrowUp') step(-1)
      else if (event.key === 'ArrowDown') step(1)
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const index = paths.indexOf(path)
  return (
    <div className="ql-overlay" onClick={props.onClose}>
      <Suspense fallback={null}>
        <QuickLookView
          lang={lang}
          payload={payload}
          loading={loading}
          navDirection={direction}
          listIndex={index}
          listTotal={paths.length}
          canPrev={index > 0}
          canNext={index >= 0 && index < paths.length - 1}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onOpenInEditor={() => props.onOpen(path)}
          onRevealInFolder={() => void window.aiOffice.revealPath(path)}
          onClose={props.onClose}
        />
      </Suspense>
    </div>
  )
}
