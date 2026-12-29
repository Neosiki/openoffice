/**
 * Frame shared by every scan screen: a bar with the title at its start side, the scrolling
 * content, and one bar at the bottom.
 */
import type { ReactNode } from 'react'
import { IconBack } from '../../components/MobileIcons'
import { Icon, IconButton, Spinner, iconPx, useDelayedVisible } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { MobileStringKey } from '../../i18n'
import './scan.css'

type Translate = ReturnType<typeof useMobileLocale>['t']

/** "1 page" or "12 pages". */
export function pageCountText(t: Translate, count: number): string {
  return count === 1 ? t('scanHomeDraftPageOne') : t('scanHomeDraftPages', { n: count })
}

export interface ScanBarProps {
  readonly title: ReactNode
  readonly subtitle?: ReactNode
  readonly onBack: () => void
  /** Drawn instead of the back button, for a mode the bar closes. */
  readonly start?: ReactNode
  readonly children?: ReactNode
  readonly backTestId?: string
}

export function ScanBar({
  title,
  subtitle,
  onBack,
  start,
  children,
  backTestId = 'scan-back-btn',
}: ScanBarProps) {
  const { t } = useMobileLocale()
  return (
    <header className="mobile-appbar scan-bar">
      {start ?? (
        <IconButton
          onClick={onBack}
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid={backTestId}
        />
      )}
      <div className="scan-bar-text">
        <h1 className="mobile-appbar-title">{title}</h1>
        {subtitle && <span className="scan-bar-subtitle">{subtitle}</span>}
      </div>
      {children}
    </header>
  )
}

export interface ScanPictureWaitProps {
  readonly active: boolean
  /** The picture on screen still shows the page before the change; it fades back. */
  readonly stale: boolean
  /** Spoken name of the page. */
  readonly label: string
}

/** Stands in the middle of a page picture while the new one is drawn. Short waits show nothing. */
export function ScanPictureWait({ active, stale, label }: ScanPictureWaitProps) {
  if (!useDelayedVisible(active)) return null
  return (
    <span className="scan-picture-wait" data-stale={stale} data-testid="scan-picture-wait">
      <span className="scan-picture-wait-mark">
        <Spinner label={label} immediate />
      </span>
    </span>
  )
}

export interface ScanScreenProps {
  readonly bar: ReactNode
  /** The bar at the bottom, outside the scrolling part. */
  readonly foot?: ReactNode
  /** Page pictures may use more than the reading width (apps/mobile/DESIGN.md). */
  readonly wide?: boolean
  readonly children?: ReactNode
  readonly testId?: string
}

export function ScanScreen({ bar, foot, wide = false, children, testId }: ScanScreenProps) {
  return (
    <div className="scan-screen" data-wide={wide} data-testid={testId}>
      {bar}
      <main className="pdf-tools-flow-body scan-flow-body">{children}</main>
      {foot}
    </div>
  )
}

/** Points to the screen or sheet a row opens; turned around in right-to-left languages. */
export function ScanRowChevron() {
  return (
    <span className="scan-row-chevron" aria-hidden="true">
      <Icon size="m">
        <path d="M9 6l6 6-6 6" />
      </Icon>
    </span>
  )
}

export interface ScanTool {
  readonly id: string
  readonly labelKey: MobileStringKey
  readonly icon: ReactNode
  readonly onPress: () => void
  readonly danger?: boolean
  readonly disabled?: boolean
  /** The tool whose settings are open beside it. */
  readonly pressed?: boolean
  readonly testId?: string
}

/** Tools with their names under the icons, in one row (two or three with large text). */
export function ScanTools({
  label,
  tools,
  testId,
}: {
  readonly label: string
  readonly tools: readonly ScanTool[]
  readonly testId?: string
}) {
  const { t } = useMobileLocale()
  return (
    <div className="scan-tools" role="toolbar" aria-label={label} data-testid={testId}>
      {tools.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className="scan-tool"
          data-danger={tool.danger ? 'true' : undefined}
          aria-pressed={tool.pressed}
          disabled={tool.disabled}
          onClick={tool.onPress}
          data-testid={tool.testId}
        >
          {tool.icon}
          <span>{t(tool.labelKey)}</span>
        </button>
      ))}
    </div>
  )
}
