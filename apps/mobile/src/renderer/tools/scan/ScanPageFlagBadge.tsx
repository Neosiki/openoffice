/**
 * Diagnostic page flag badge and one-line explanation bar (spec section 6.4).
 *
 * Phase 1 renders produce no flags, so badges stay hidden until synthetic diagnostics (tests)
 * or Phase 2 book processing (T10/T14) attach flags to a page.
 */
import type { ScanPageFlag } from '@genoffice/mobile-bridge/scan'
import { ScanWarningIcon } from '../../components/icons/scanReview'
import { InlineNotice, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export interface ScanFlagCopy {
  readonly title: MobileStringKey
  readonly desc: MobileStringKey
}

const FLAG_COPY: Record<ScanPageFlag, ScanFlagCopy> = {
  dewarpFailed: {
    title: 'scanFlagDewarpFailedTitle',
    desc: 'scanFlagDewarpFailedDesc',
  },
  splitFailed: {
    title: 'scanFlagSplitFailedTitle',
    desc: 'scanFlagSplitFailedDesc',
  },
  fingerOverText: {
    title: 'scanFlagFingerOverTextTitle',
    desc: 'scanFlagFingerOverTextDesc',
  },
  possibleDuplicate: {
    title: 'scanFlagPossibleDuplicateTitle',
    desc: 'scanFlagPossibleDuplicateDesc',
  },
}

export function scanFlagCopy(flag: ScanPageFlag): ScanFlagCopy {
  return FLAG_COPY[flag]
}

export interface ScanPageFlagBadgeProps {
  readonly flags: readonly ScanPageFlag[]
  readonly pageIndex: number
  readonly active: boolean
  readonly onToggle: () => void
}

/** Small indicator button overlaid on a thumbnail when a page carries diagnostic flags. */
export function ScanPageFlagBadge({ flags, pageIndex, active, onToggle }: ScanPageFlagBadgeProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null

  const label = flags.map((f) => t(FLAG_COPY[f].title)).join(', ')

  return (
    <button
      type="button"
      className="scan-flag-badge-btn"
      aria-label={`${t('scanFlagBadgeLabel')}: ${label}`}
      aria-expanded={active}
      title={label}
      data-testid={`scan-page-flag-${pageIndex}`}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      <span className="scan-flag-badge-pill">
        <ScanWarningIcon size={iconPx('s')} />
        {flags.length > 1 && <span className="scan-flag-badge-count">{flags.length}</span>}
      </span>
    </button>
  )
}

export interface ScanPageFlagExplainBarProps {
  readonly flags: readonly ScanPageFlag[]
  readonly testId?: string
}

/** One-line explanation notice shown when the user taps a page flag badge or edits a flagged page. */
export function ScanPageFlagExplainBar({
  flags,
  testId = 'scan-flag-explanation',
}: ScanPageFlagExplainBarProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null

  const message = flags.map((f) => `${t(FLAG_COPY[f].title)} — ${t(FLAG_COPY[f].desc)}`).join(' · ')

  return <InlineNotice tone="warning" message={message} testId={testId} />
}
