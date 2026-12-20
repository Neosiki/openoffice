import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { DocTypeIcon, IconBack } from '../../components/MobileIcons'
import { IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { useViewportLayout } from '../../shell/useViewportLayout'

/** Large text may need two rows of buttons, and a toast must not lie over them. */
function keepToastsAbove(foot: HTMLElement): () => void {
  const root = document.documentElement
  const measure = () => root.style.setProperty('--voice-foot-h', `${foot.offsetHeight}px`)
  measure()
  root.dataset.voiceFoot = ''
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
  watch?.observe(foot)
  return () => {
    watch?.disconnect()
    delete root.dataset.voiceFoot
    root.style.removeProperty('--voice-foot-h')
  }
}

/**
 * The screens before there is a note to work on: only the way back and a title. Back leaves the
 * screen and never ends a recording.
 */
export function VoiceFrame({
  title,
  state,
  live = false,
  onBack,
  foot,
  children,
}: {
  readonly title: string
  readonly state?: string
  /** sound is being recorded */
  readonly live?: boolean
  readonly onBack: () => void
  readonly foot?: ReactNode
  readonly children: ReactNode
}) {
  const { t } = useMobileLocale()
  const { isTablet } = useViewportLayout()
  useBackLayer(true, onBack)
  const footer = useRef<HTMLElement>(null)
  const hasFoot = foot !== undefined
  useLayoutEffect(() => {
    if (hasFoot && footer.current) return keepToastsAbove(footer.current)
  }, [hasFoot])
  return (
    <div
      className={isTablet ? 'mobile-shell mobile-shell-tablet' : 'mobile-shell mobile-shell-phone'}
    >
      <header className="mobile-editor-header" data-testid="voice-header">
        <IconButton
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          onClick={onBack}
          data-testid="voice-back"
        />
        <div className="mobile-header-title-wrap">
          <DocTypeIcon format="voicenote" size={20} />
          <div className="mobile-header-title-stack">
            <h1 className="mobile-header-title">{title}</h1>
            {state && (
              <span className="voice-state" data-live={live || undefined} role="status">
                {state}
              </span>
            )}
          </div>
        </div>
      </header>
      <main className="voice-body">
        <div className="voice-column">{children}</div>
      </main>
      {foot && (
        <footer ref={footer} className="voice-foot">
          <div className="voice-foot-row">{foot}</div>
        </footer>
      )}
    </div>
  )
}
