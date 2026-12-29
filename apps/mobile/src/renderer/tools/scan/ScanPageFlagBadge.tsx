/**
 * Diagnostic page flags: the note under a page and their explanation (spec section 6.4).
 *
 * Maps real engine render diagnostics (`dewarpFailed`, `splitFailed`, `fingerOverText`) and
 * capture diagnostics (`possibleDuplicate`) onto notes under the pictures and plain-language
 * explanations, recomputing flags whenever a page or its source settings are edited.
 */
import type {
  ScanDraftPage,
  ScanDraftSource,
  ScanPageFlag,
  ScanRenderDiagnostics,
  ScanSourceDiagnostics,
} from '@genoffice/mobile-bridge/scan'
import { ScanWarningIcon } from '../../components/icons/scanReview'
import { InlineNotice, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export const SCAN_PAGE_FLAG_ORDER: readonly ScanPageFlag[] = [
  'dewarpFailed',
  'splitFailed',
  'fingerOverText',
  'possibleDuplicate',
]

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

export function diagnosticsToPageFlags(
  diagnostics:
    | Pick<
        ScanSourceDiagnostics,
        'dewarpFailed' | 'splitFailed' | 'fingerOverText' | 'possibleDuplicate'
      >
    | null
    | undefined,
): ScanPageFlag[] {
  if (!diagnostics) return []
  const out: ScanPageFlag[] = []
  if (diagnostics.dewarpFailed) out.push('dewarpFailed')
  if (diagnostics.splitFailed) out.push('splitFailed')
  if (diagnostics.fingerOverText) out.push('fingerOverText')
  if (diagnostics.possibleDuplicate) out.push('possibleDuplicate')
  return out
}

/**
 * Resolves the active diagnostic flags for a page in canonical order.
 * When live `renderDiagnostics` from `scan-engine` is present for the page's current settings,
 * engine-computed flags (`dewarpFailed`, `splitFailed`, `fingerOverText`) come directly from it
 * so edits immediately recompute or clear stale flags.
 */
export function resolvePageFlags(
  page: Pick<ScanDraftPage, 'flags' | 'damaged'>,
  source?: Pick<ScanDraftSource, 'diagnostics'> | null,
  renderDiagnostics?: ScanRenderDiagnostics | null,
): ScanPageFlag[] {
  if (page.damaged) return []
  const active = new Set<ScanPageFlag>()
  if (renderDiagnostics) {
    for (const flag of diagnosticsToPageFlags(renderDiagnostics)) {
      active.add(flag)
    }
    if (page.flags.includes('possibleDuplicate') || source?.diagnostics.possibleDuplicate) {
      active.add('possibleDuplicate')
    }
  } else {
    for (const flag of page.flags) active.add(flag)
    for (const flag of diagnosticsToPageFlags(source?.diagnostics)) {
      active.add(flag)
    }
  }
  return SCAN_PAGE_FLAG_ORDER.filter((flag) => active.has(flag))
}

export interface ScanPageFlagBadgeProps {
  readonly flags: readonly ScanPageFlag[]
  readonly pageIndex: number
  readonly disabled?: boolean
  readonly onPress: () => void
}

/** The first flag of a page in words, with how many more there are. A press explains them. */
export function ScanPageFlagBadge({ flags, pageIndex, disabled, onPress }: ScanPageFlagBadgeProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null
  const names = flags.map((f) => t(FLAG_COPY[f].title))
  return (
    <button
      type="button"
      className="scan-flag"
      aria-label={`${t('scanPageLabel', { n: pageIndex + 1 })}, ${t('scanFlagBadgeLabel')}: ${names.join(', ')}`}
      aria-haspopup="dialog"
      disabled={disabled}
      data-flags={flags.join(',')}
      data-testid={`scan-page-flag-${pageIndex}`}
      onClick={onPress}
    >
      <ScanWarningIcon size={iconPx('s')} />
      <span>{names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0]}</span>
    </button>
  )
}

export interface ScanPageFlagExplainBarProps {
  readonly flags: readonly ScanPageFlag[]
  readonly testId?: string
}

/** One-line explanation shown above a flagged page in the page editor. */
export function ScanPageFlagExplainBar({
  flags,
  testId = 'scan-flag-explanation',
}: ScanPageFlagExplainBarProps) {
  const { t } = useMobileLocale()
  if (flags.length === 0) return null

  const message = flags.map((f) => `${t(FLAG_COPY[f].title)} — ${t(FLAG_COPY[f].desc)}`).join(' · ')

  return <InlineNotice tone="warning" message={message} testId={testId} />
}
