// The bar at the bottom while a recording is listened to (approved picture 7).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { htmlLang, type Lang } from '@genoffice/i18n'
import { formatNoteTime } from '@genoffice/voice-note'
import { SPEEDS, type Player } from '../../../../../../../voice/src/renderer/player/player'
import { IconClose } from '../../../../components/MobileIcons'
import { IconVoicePause, IconVoicePlay } from '../../../../components/icons/voice'
import { Button, IconButton, iconPx } from '../../../../ds'
import { MOBILE_WINDOW_MEDIUM_PX, useViewportLayout } from '../../../../shell/useViewportLayout'
import { remember, remembered } from '../../../voice/remembered'
import type { PdfFeatureContext } from '../../edit/types'
import type { ListeningView } from './listening'

type T = PdfFeatureContext['t']

const STEP_MS = 5_000
const STILL = { playing: false, failed: false }
const never = () => () => {}
const still = () => STILL

const keptSpeed = (): number => SPEEDS.find((speed) => String(speed) === remembered('speed')) ?? 1

/** Where the sound is, moved in place. The sound follows a finger when it lifts. */
function SeekLine({
  player,
  durationMs,
  t,
}: {
  readonly player: Player | null
  readonly durationMs: number
  readonly t: T
}) {
  const line = useRef<HTMLDivElement>(null)
  const now = useRef<HTMLSpanElement>(null)
  const finger = useRef<number | null>(null)

  const show = (atMs: number) => {
    const text = formatNoteTime(atMs)
    if (now.current && now.current.textContent !== text) now.current.textContent = text
    const el = line.current
    if (!el) return
    el.style.setProperty('--m-listen-at', `${(100 * atMs) / Math.max(1, durationMs)}%`)
    el.setAttribute('aria-valuenow', String(Math.round(atMs / 1_000)))
    el.setAttribute('aria-valuetext', text)
  }
  const showRef = useRef(show)
  showRef.current = show
  useEffect(() => {
    if (!player) return showRef.current(0)
    return player.onMove((atMs) => void (finger.current === null && showRef.current(atMs)))
  }, [player, durationMs])

  const isRtl = () => getComputedStyle(line.current!).direction === 'rtl'
  const follow = (clientX: number) => {
    const { left, right, width } = line.current!.getBoundingClientRect()
    const part = (isRtl() ? right - clientX : clientX - left) / Math.max(1, width)
    finger.current = durationMs * Math.max(0, Math.min(1, part))
    show(finger.current)
  }
  const lift = (goes: boolean) => {
    const atMs = finger.current
    finger.current = null
    if (atMs === null || !player) return
    if (goes) player.seek(atMs)
    else show(player.nowMs)
  }

  return (
    <>
      <span ref={now} className="m-pdf-listen-time" dir="ltr" data-testid="pdf-listen-now" />
      <div
        ref={line}
        className="m-pdf-listen-line"
        role="slider"
        tabIndex={0}
        aria-label={t('voiceListenAt')}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1_000)}
        aria-valuenow={0}
        aria-disabled={player === null || undefined}
        onPointerDown={(event) => {
          if (event.button !== 0 || !player) return
          event.currentTarget.setPointerCapture?.(event.pointerId)
          follow(event.clientX)
        }}
        onPointerMove={(event) => {
          if (finger.current !== null) follow(event.clientX)
        }}
        onPointerUp={() => lift(true)}
        onPointerCancel={() => lift(false)}
        onKeyDown={(event) => {
          const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
          if (!by || !player) return
          event.preventDefault()
          player.jump(by * (isRtl() ? -1 : 1) * STEP_MS)
        }}
        data-testid="pdf-listen-line"
      >
        <span className="m-pdf-listen-track" />
        <span className="m-pdf-listen-head" />
      </div>
      <span className="m-pdf-listen-time" dir="ltr">
        {formatNoteTime(durationMs)}
      </span>
    </>
  )
}

export function ListenBar({
  view,
  lang,
  t,
  onClose,
}: {
  /** Null: which recording it will be is still being read. */
  readonly view: ListeningView | null
  readonly lang: Lang
  readonly t: T
  readonly onClose: () => void
}) {
  const { width } = useViewportLayout()
  const player = view?.player ?? null
  const { playing, failed } = useSyncExternalStore(
    player?.subscribe ?? never,
    player?.getState ?? still,
  )
  const [speed, setSpeed] = useState(keptSpeed)
  useEffect(() => {
    if (player) player.speed = speed
    remember('speed', String(speed))
  }, [player, speed])
  const waits = !player && !view?.failed
  const times = (value: number) =>
    t('voiceTimes', { times: new Intl.NumberFormat(htmlLang(lang)).format(value) })
  return (
    <div
      className="m-pdf-listen"
      role="group"
      aria-label={view ? view.recording.name : t('pdfRecordListen')}
      aria-busy={waits || undefined}
      data-testid="pdf-listen-bar"
    >
      {(failed || view?.failed) && (
        <p className="m-pdf-listen-problem" role="alert">
          {t('voiceSoundFailed')}
        </p>
      )}
      <div className="m-pdf-listen-row">
        <IconButton
          className="m-pdf-listen-play"
          label={t(playing ? 'voicePauseSound' : 'voicePlaySound')}
          icon={
            playing ? <IconVoicePause size={iconPx('l')} /> : <IconVoicePlay size={iconPx('l')} />
          }
          disabled={!player}
          onClick={() => player?.toggle()}
          data-testid="pdf-listen-play"
        />
        <SeekLine player={player} durationMs={view?.recording.durationMs ?? 0} t={t} />
        {width >= MOBILE_WINDOW_MEDIUM_PX && (
          <Button
            variant="ghost"
            aria-label={`${t('voiceSpeed')} ${times(speed)}`}
            onClick={() =>
              setSpeed(SPEEDS[(SPEEDS.findIndex((s) => s === speed) + 1) % SPEEDS.length]!)
            }
            data-testid="pdf-listen-speed"
          >
            {times(speed)}
          </Button>
        )}
        <IconButton
          label={t('voiceClose')}
          icon={<IconClose size={iconPx('m')} />}
          onClick={onClose}
          data-testid="pdf-listen-close"
        />
      </div>
    </div>
  )
}
