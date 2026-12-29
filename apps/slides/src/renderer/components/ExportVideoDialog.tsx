/** Export as Video: how large, how long each slide stays up; then how far it has got, with a way out. */
import { useEffect, useRef, useState } from 'react'
import { Dropdown } from '@genoffice/ui'
import { useI18n } from '../i18n/locale'
import type { VideoExportOptions } from '../video-export/export-video'
import { Check, DialogCard, StepField, stepNumber } from './dialog-parts'
import { useModalDialog } from './modal-dialog'

const SIZES: ReadonlyArray<readonly [VideoExportOptions['height'], string]> = [
  [2160, '2160p (4K)'],
  [1080, '1080p (Full HD)'],
  [720, '720p (HD)'],
  [480, '480p'],
]
/** What PowerPoint gives a slide without a time of its own */
const DEFAULT_SECONDS = 5
const SECONDS = { min: 1, max: 3600, from: DEFAULT_SECONDS }

export function ExportVideoDialog({
  onCreate,
  onClose,
}: {
  /** Asks where to and makes the video; false when no place was picked, and the choices stay up */
  onCreate: (
    opts: VideoExportOptions,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useI18n()
  const [height, setHeight] = useState<VideoExportOptions['height']>(1080)
  const [seconds, setSeconds] = useState(String(DEFAULT_SECONDS))
  const [useTimings, setUseTimings] = useState(true)
  /** whether the deck has any time or narration to go by */
  const [timed, setTimed] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const making = useRef<AbortController | null>(null)

  useEffect(() => {
    let stale = false
    void window.slidesApi.getShowTimings().then((list) => {
      if (!stale) setTimed(list.some((s) => s.advanceMs != null || !!s.narrationIds?.length))
    })
    return () => {
      stale = true
      making.current?.abort()
    }
  }, [])

  const secs = Number(seconds.replace(',', '.'))
  const valid = secs >= SECONDS.min && secs <= SECONDS.max
  const create = async () => {
    if (making.current || !valid) return
    const stop = new AbortController()
    making.current = stop
    const opts = { height, defaultSlideMs: secs * 1000, useTimings: timed && useTimings }
    let done = true
    try {
      done = await onCreate(opts, setProgress, stop.signal)
    } finally {
      making.current = null
      if (done) onClose()
    }
  }

  if (progress !== null)
    return <Making fraction={progress} onCancel={() => making.current?.abort()} />
  return (
    <DialogCard
      title={t('appExportVideoTitle')}
      className="export-video-dialog"
      ok={t('appExportVideoCreate')}
      okDisabled={!valid}
      onOk={() => void create()}
      onClose={onClose}
    >
      <label>
        {t('appExportVideoResolution')}
        <Dropdown
          ariaLabel={t('appExportVideoResolution')}
          value={String(height)}
          options={SIZES.map(([value, label]) => ({ value: String(value), label }))}
          onPick={(value) => setHeight(Number(value) as VideoExportOptions['height'])}
        />
      </label>
      <StepField
        label={t('appExportVideoSeconds')}
        value={seconds}
        invalid={!valid}
        onChange={setSeconds}
        step={(dir) => stepNumber(seconds, dir, SECONDS)}
      />
      {timed && (
        <Check
          label={t('appExportVideoUseTimings')}
          checked={useTimings}
          onChange={setUseTimings}
        />
      )}
    </DialogCard>
  )
}

/** The video under way. Nothing else can be done meanwhile: it is made of the slides as they are. */
function Making({ fraction, onCancel }: { fraction: number; onCancel: () => void }) {
  const { t } = useI18n()
  const { titleId, dialogProps } = useModalDialog(onCancel)
  const percent = Math.floor(fraction * 100)
  return (
    <div className="modal-backdrop">
      <div className="modal export-video-dialog" {...dialogProps}>
        <h2 id={titleId}>{t('appExportVideoTitle')}</h2>
        <p>{t('appExportVideoProgress', { percent })}</p>
        <div
          className="export-video-bar"
          role="progressbar"
          aria-labelledby={titleId}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div style={{ width: `${percent}%` }} />
        </div>
        <div className="modal-actions">
          <button onClick={onCancel}>{t('appExportVideoCancel')}</button>
        </div>
      </div>
    </div>
  )
}
