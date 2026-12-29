/** Trim Video / Trim Audio: the media with a bar under it whose two ends say what plays. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { MediaData } from '../../shared/ipc'
import { useI18n } from '../i18n/locale'
import { DEFAULT_PLAYBACK, runMedia, type MediaRun } from '../media-run'
import { formatClipTime, LEAST_CLIP_MS, moveClipEnd, parseClipTime, type Clip } from '../media-trim'
import { DialogCard, StepField } from './dialog-parts'

const STEP_MS = 100

export function TrimMediaDialog({
  media,
  onClose,
  onOk,
}: {
  media: MediaData
  onClose: () => void
  /** what is cut off each end, in ms */
  onOk: (trim: { trimStartMs: number; trimEndMs: number }) => void
}) {
  const { t } = useI18n()
  const player = useRef<HTMLMediaElement | null>(null)
  const run = useRef<MediaRun | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [length, setLength] = useState<number | null>(null)
  const [unread, setUnread] = useState(false)
  const [clip, setClip] = useState<Clip>({ start: 0, end: 0 })
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  /** What is being typed into a field, until it is a time */
  const [typed, setTyped] = useState<{ which: keyof Clip; text: string } | null>(null)

  // the preview plays the clip as it stands: a run for each
  useEffect(() => {
    const el = player.current
    if (!el || !length) return
    const { volume, muted } = media.playback
    const next = runMedia(el, {
      ...DEFAULT_PLAYBACK,
      volume,
      muted,
      trimStartMs: clip.start,
      trimEndMs: Math.max(0, length - clip.end),
    })
    next.onPhase = (phase) => setPlaying(phase === 'playing')
    run.current = next
    return () => {
      next.dispose()
      run.current = null
    }
  }, [clip, length, media])

  const read = (el: HTMLMediaElement) => {
    const ms = Math.round(el.duration * 1000)
    if (!Number.isFinite(ms) || ms <= 0) {
      setUnread(true)
      return
    }
    const { trimStartMs, trimEndMs } = media.playback
    const kept = ms - trimEndMs - trimStartMs >= Math.min(LEAST_CLIP_MS, ms)
    setLength(ms)
    setClip(kept ? { start: trimStartMs, end: ms - trimEndMs } : { start: 0, end: ms })
  }
  const move = (which: keyof Clip, ms: number) => {
    if (!length) return
    const next = moveClipEnd(clip, which, ms, length)
    player.current?.pause()
    setClip(next)
    // the frame at the end being moved is the one to see
    if (player.current) player.current.currentTime = next[which] / 1000
  }
  const share = (ms: number) => `${(100 * ms) / (length || 1)}%`

  const handle = (which: keyof Clip, label: string) => (
    <div
      className={`trim-handle ${which}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={length ?? 0}
      aria-valuenow={clip[which]}
      aria-valuetext={formatClipTime(clip[which])}
      style={{ left: share(clip[which]) }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const box = bar.current?.getBoundingClientRect()
        if (!box?.width || !length || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        move(which, ((e.clientX - box.left) / box.width) * length)
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!dir) return
        e.preventDefault()
        move(which, clip[which] + dir * STEP_MS)
      }}
    />
  )
  const field = (which: keyof Clip, label: string) => (
    <StepField
      label={label}
      value={typed?.which === which ? typed.text : formatClipTime(clip[which])}
      disabled={!length}
      invalid={typed?.which === which && parseClipTime(typed.text) === null}
      onChange={(text) => {
        const ms = parseClipTime(text)
        setTyped({ which, text })
        if (ms !== null) move(which, ms)
      }}
      step={(dir) =>
        length
          ? formatClipTime(moveClipEnd(clip, which, clip[which] + dir * STEP_MS, length)[which])
          : null
      }
    />
  )
  const props = {
    src: media.dataUrl,
    preload: 'auto',
    onLoadedMetadata: (e: { currentTarget: HTMLMediaElement }) => read(e.currentTarget),
    onError: () => setUnread(true),
    onTimeUpdate: (e: { currentTarget: HTMLMediaElement }) =>
      setAt(e.currentTarget.currentTime * 1000),
  }
  return (
    <DialogCard
      title={t(media.kind === 'video' ? 'ribbonPbTrimVideo' : 'ribbonPbTrimAudio')}
      className="trim-dialog"
      okDisabled={!length}
      onClose={onClose}
      onOk={() => {
        if (length) onOk({ trimStartMs: clip.start, trimEndMs: Math.max(0, length - clip.end) })
      }}
    >
      {media.kind === 'video' ? (
        <video {...props} ref={(el) => void (player.current = el)} playsInline />
      ) : (
        <audio {...props} ref={(el) => void (player.current = el)} />
      )}
      {unread ? (
        <p role="alert">{t('ribbonPbTrimUnread')}</p>
      ) : (
        <>
          <div className="trim-row">
            <button
              type="button"
              className="trim-play"
              disabled={!length}
              aria-label={t(playing ? 'ribbonAnimMediaPause' : 'ribbonAnimMediaPlay')}
              onClick={() => {
                const now = run.current
                if (!now) return
                const { start, end } = clip
                // from the clip's start, unless it stands paused somewhere inside
                if (!playing && (at < start || at >= end - 50 || now.phase === 'ready')) now.play()
                else now.toggle()
              }}
            >
              {playing ? '\u23F8\uFE0E' : '\u25B6\uFE0E'}
            </button>
            <div className="trim-bar" ref={bar}>
              <div
                className="trim-kept"
                style={{ left: share(clip.start), width: share(clip.end - clip.start) }}
              />
              {length !== null && (
                <div className="trim-at" style={{ left: share(Math.min(at, length)) }} />
              )}
              {handle('start', t('ribbonPbTrimStart'))}
              {handle('end', t('ribbonPbTrimEnd'))}
            </div>
          </div>
          <div className="trim-fields" onBlur={() => setTyped(null)}>
            {field('start', t('ribbonPbTrimStart'))}
            {field('end', t('ribbonPbTrimEnd'))}
            <span className="trim-length">
              {t('ribbonPbTrimLength', { time: formatClipTime(clip.end - clip.start) })}
            </span>
          </div>
        </>
      )}
    </DialogCard>
  )
}
