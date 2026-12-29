/** The player's bar under a video or a sound the mouse is over in a show ("Show Media Controls"). */
import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/locale'
import type { MediaRun } from '../media-run'
import { formatClock } from '../slideshow-utils'

export function ShowMediaBar({
  run,
  left,
  top,
  width,
  onOver,
}: {
  run: MediaRun
  /** px on the show's slide: where the bar begins, and how wide the object is */
  left: number
  top: number
  width: number
  /** the mouse came onto the bar, or left it */
  onOver: (over: boolean) => void
}) {
  const { t } = useI18n()
  const { media } = run
  const [, redraw] = useState(0)
  useEffect(() => {
    const seen = () => redraw((n) => n + 1)
    const events = ['timeupdate', 'play', 'pause', 'volumechange', 'durationchange', 'seeked']
    for (const e of events) media.addEventListener(e, seen)
    return () => {
      for (const e of events) media.removeEventListener(e, seen)
    }
  }, [media])
  // what the trim leaves is all there is of it: the time counts from its start
  const { start, end } = run.clip()
  const length = Number.isFinite(end) ? end - start : 0
  const at = Math.max(0, Math.min(media.currentTime - start, length || Infinity))
  const playing = !media.paused
  return (
    <div
      className="ss-media-bar"
      style={{ left, top, width: Math.max(width, 260) }}
      onMouseEnter={() => onOver(true)}
      onMouseLeave={() => onOver(false)}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label={t(playing ? 'ribbonAnimMediaPause' : 'ribbonAnimMediaPlay')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run.toggle}
      >
        {playing ? '\u23F8\uFE0E' : '\u25B6\uFE0E'}
      </button>
      <input
        type="range"
        min={0}
        max={length || 1}
        step={0.05}
        value={Math.min(at, length || 1)}
        aria-label={formatClock(at * 1000)}
        // the arrow keys stay the show's
        tabIndex={-1}
        onChange={(e) => {
          media.currentTime = start + Number(e.target.value)
        }}
        onPointerUp={(e) => e.currentTarget.blur()}
      />
      <span className="ss-media-time">
        {formatClock(at * 1000)} / {formatClock(length * 1000)}
      </span>
      <input
        type="range"
        className="ss-media-volume"
        min={0}
        max={1}
        step={0.05}
        value={run.muted ? 0 : run.volume}
        aria-label={t('paneMediaVolume')}
        tabIndex={-1}
        onChange={(e) => {
          run.muted = false
          run.volume = Number(e.target.value)
          redraw((n) => n + 1)
        }}
        onPointerUp={(e) => e.currentTarget.blur()}
      />
    </div>
  )
}
