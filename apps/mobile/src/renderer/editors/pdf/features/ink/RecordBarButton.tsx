// The bar's [Record] while it runs: the microphone and the time. Only this button follows the
// time, so the bar and the page layers do not render every second. A phone's row has no room
// beside the microphone, so the time stands under it and the rows stay as they are.
import { useSyncExternalStore } from 'react'
import { RecordPicture } from './toolPictures'
import type { InkRecordButton, InkRecordTime } from './types'

const NO_TIME: InkRecordTime = { subscribe: () => () => {}, read: () => '' }

export interface RecordBarButtonProps {
  readonly record: InkRecordButton
  readonly expanded: boolean
  /** The time under the microphone instead of beside it. */
  readonly small: boolean
  onPress(): void
}

export function RecordBarButton({ record, expanded, small, onPress }: RecordBarButtonProps) {
  const time = record.time ?? NO_TIME
  const now = useSyncExternalStore(time.subscribe, time.read)
  return (
    <button
      type="button"
      className={`ds-edit-bar-btn m-pdf-ink-record${small ? '' : ' ds-edit-bar-btn-text'}`}
      title={record.label}
      aria-expanded={expanded}
      onClick={onPress}
      data-item="record"
      data-small={small || undefined}
      data-testid="pdf-ink-record"
    >
      <span className="mobile-sr-only">{record.label}</span>
      <RecordPicture live={record.state === 'on'} />
      <span className="m-pdf-ink-record-time">{now}</span>
    </button>
  )
}
