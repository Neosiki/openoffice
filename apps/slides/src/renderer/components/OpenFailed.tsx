/** Shown in place of the deck when the tab's file did not open: what happened and one way on. */
import type { OpenFailure, OpenFailureReason } from '../../shared/ipc'
import { useI18n, type StringKey } from '../i18n/locale'

const WHY: Record<OpenFailureReason, StringKey> = {
  'too-large': 'appOpenFailedTooLarge',
  damaged: 'appOpenFailedDamaged',
  missing: 'appOpenFailedMissing',
  blocked: 'appOpenFailedBlocked',
  declined: 'appOpenFailedDeclined',
}

/** 1024-based like the file explorers, one decimal from GB up */
export function fileSizeText(bytes: number | null): string {
  if (bytes === null) return '?'
  const mb = bytes / 1024 / 1024
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`
}

export function OpenFailed({ failure, onRetry }: { failure: OpenFailure; onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <div className="start-screen" role="alert">
      <h2 className="open-failed-title">{t('appOpenFailedTitle', { name: failure.name })}</h2>
      <p className="open-failed-why">
        {t(WHY[failure.reason], { size: fileSizeText(failure.sizeBytes) })}
      </p>
      <button className="btn-primary" onClick={onRetry}>
        {t('appOpenFailedRetry')}
      </button>
    </div>
  )
}
