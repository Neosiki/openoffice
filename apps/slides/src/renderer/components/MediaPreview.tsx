/** A video or a sound playing on the slide being edited, over its poster, by its Playback options. */
import { useEffect, useRef } from 'react'
import type { MediaData } from '../../shared/ipc'
import { useI18n } from '../i18n/locale'
import { DEFAULT_PLAYBACK, runMedia } from '../media-run'

/** A sound has no picture: this much height for the browser's own controls */
const AUDIO_CONTROLS_H = 40

export function MediaPreview({
  media,
  box,
  onClose,
}: {
  media: MediaData
  box: { x: number; y: number; w: number; h: number }
  onClose: () => void
}) {
  const { t } = useI18n()
  const player = useRef<HTMLMediaElement | null>(null)
  const video = media.kind === 'video'
  useEffect(() => {
    const el = player.current
    if (!el) return
    // editing, a loop would never let go: it plays through once
    const run = runMedia(el, { ...DEFAULT_PLAYBACK, ...media.playback, loop: false })
    run.play()
    return () => {
      el.pause()
      run.dispose()
    }
  }, [media])
  const props = { src: media.dataUrl, controls: true }
  return (
    <div
      className={`media-preview ${media.kind}`}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: video ? box.h : Math.max(box.h, AUDIO_CONTROLS_H),
      }}
    >
      {video ? (
        <video {...props} ref={(el) => void (player.current = el)} />
      ) : (
        <audio {...props} ref={(el) => void (player.current = el)} />
      )}
      <button
        onClick={onClose}
        data-tip={t('appMediaCloseTitle')}
        aria-label={t('appMediaCloseTitle')}
      >
        ×
      </button>
    </div>
  )
}
