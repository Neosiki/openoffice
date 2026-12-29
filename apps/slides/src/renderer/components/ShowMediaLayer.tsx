/**
 * Audio/video layer during a show: DOM players stacked over video/audio nodes, those
 * inside groups included, each where its groups put it.
 * In the editor media only has poster frames; a show must be able to play, or decks
 * with video are crippled. Playback is driven two ways, like PowerPoint:
 * - media animations (Play / Pause / Stop in the click sequence) arrive as `commands`
 *   from the animation player and are applied in order as the cursor reaches them;
 * - a click on the media itself toggles play/pause ("When Clicked On"); inside a group a
 *   click only ever starts it.
 * The sound an effect starts with arrives the same way, and has nothing on the slide.
 * How each plays (its trim, its volume, over again) is media-run's, by its Playback options.
 * Everything stops when the page turns (the layer remounts per slide), but for the sounds that
 * play across slides, which the show itself holds.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PictureRenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { MediaData } from '../../shared/ipc'
import type { MediaCommand, MediaCommandKind } from '../animation-play'
import { mediaOnSlide } from '../group-members'
import { DEFAULT_PLAYBACK, runMedia, type MediaPhase, type MediaRun } from '../media-run'
import type { CarriedMedia } from '../show-carried-media'
import { ShowMediaBar } from './ShowMediaBar'

/** How long the bar stays up after the mouse has left the object, and how tall it is */
const BAR_LINGER_MS = 250
const BAR_H = 34

/** The part of the picture its crop leaves, which the film shows as well */
const cropped = (srcRect: PictureRenderNode['srcRect']): React.CSSProperties =>
  srcRect
    ? ({
        objectViewBox: `inset(${[srcRect.t, srcRect.r, srcRect.b, srcRect.l]
          .map((side) => `${side * 100}%`)
          .join(' ')})`,
      } as React.CSSProperties)
    : {}

/** One player of the slide's own, handed up once its element is there. */
function Player({
  media,
  silent,
  onRun,
  ...props
}: {
  media: MediaData
  silent: boolean
  onRun: (run: MediaRun | null) => void
} & React.HTMLAttributes<HTMLMediaElement>) {
  const ref = useRef<HTMLMediaElement | null>(null)
  const hand = useRef(onRun)
  hand.current = onRun
  useLayoutEffect(() => {
    const run = runMedia(ref.current!, media.playback ?? DEFAULT_PLAYBACK, { silent })
    hand.current(run)
    return () => {
      hand.current(null)
      run.dispose()
    }
  }, [media, silent])
  return media.kind === 'video' ? (
    <video
      ref={(el) => void (ref.current = el)}
      src={media.dataUrl}
      playsInline
      muted={silent}
      {...props}
    />
  ) : (
    <audio ref={(el) => void (ref.current = el)} src={media.dataUrl} muted={silent} />
  )
}

export function ShowMediaLayer({
  slide,
  slideIndex,
  width,
  commands,
  triggerSounds,
  epoch,
  mediaBase,
  muted = false,
  interactive = true,
  hiddenIds,
  calledIds,
  controls = false,
  carried,
}: {
  slide: RenderSlide
  slideIndex: number
  width: number
  commands: MediaCommand[]
  /** The sounds effects on a trigger have started, in order (see AnimPlayer.triggerSounds) */
  triggerSounds?: string[]
  /** Player load/seek generation: the applied cursor is re-based on mediaBase when it changes */
  epoch: number
  /** Commands the player's load/seek already counts as fired (see AnimPlayer.mediaBase) */
  mediaBase: number
  /** Presenter's own preview: plays in sync but silent (the audience window carries the sound) */
  muted?: boolean
  /** false = clicks fall through (presenter stage keeps its ink tools) */
  interactive?: boolean
  /** Media that are not on screen while they are not playing: a recorded narration never is */
  hiddenIds?: ReadonlySet<string>
  /**
   * Media the slide's timing has a Play, Pause or Stop for. Inside a group only these take
   * a click, as in PowerPoint, where grouping a video takes its effects away.
   */
  calledIds?: ReadonlySet<string>
  /** Show Media Controls: a player's bar comes up while the mouse is over a video or a sound */
  controls?: boolean
  /** The show's own hold on the sounds that play across slides */
  carried?: CarriedMedia
}) {
  const k = width / slide.widthPx
  const nodes = useMemo(() => mediaOnSlide(slide.nodes), [slide.nodes])
  const topLevel = useMemo(() => new Set(slide.nodes.map((n) => n.sourceId)), [slide.nodes])
  const [urls, setUrls] = useState<Record<string, MediaData>>({})
  const [phases, setPhases] = useState<Record<string, MediaPhase>>({})
  const runs = useRef(new Map<string, MediaRun>())
  const keep = (id: string, run: MediaRun | null) => {
    if (!run) {
      runs.current.delete(id)
      return
    }
    runs.current.set(id, run)
    run.onPhase = (phase) => setPhases((p) => ({ ...p, [id]: phase }))
  }
  const carriedKey = (id: string) => `${slideIndex}:${id}`
  /** A sound that goes on past this slide */
  const isCarried = (media: MediaData): boolean =>
    !!carried && media.kind === 'audio' && media.playback?.slides > 1
  const play = (id: string, run: MediaRun) => {
    const media = urls[id]
    if (media && isCarried(media)) carried!.start(carriedKey(id), media.playback.slides)
    else run.play()
  }
  useEffect(() => {
    let cancelled = false
    setUrls({})
    setPhases({})
    for (const n of nodes) {
      void window.slidesApi.getMediaData(slideIndex, n.sourceId).then((d) => {
        if (cancelled || !d) return
        if (isCarried(d)) {
          const run = carried!.runOf(carriedKey(n.sourceId), d)
          keep(n.sourceId, run)
          setPhases((p) => ({ ...p, [n.sourceId]: run.phase }))
        }
        setUrls((u) => ({ ...u, [n.sourceId]: d }))
      })
    }
    const live = runs.current
    return () => {
      cancelled = true
      // the ones that go on are the show's from here: no one is left to tell
      for (const run of live.values()) run.onPhase = null
      live.clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideIndex])

  // Apply the commands not seen yet, in order; a command whose element has not mounted
  // (media bytes still loading) blocks the tail until the URL arrives. A load/seek re-bases
  // the cursor on what the player counts as already fired (never below it, so a page landed
  // on in its played state stays silent; never above what was applied, so the audience's
  // per-cursor seeks keep firing the steps reached since). Callers key the layer per slide.
  const applied = useRef(0)
  const seenEpoch = useRef<number | null>(null)
  const sounds = useRef({
    urls: new Map<string, Promise<string | null>>(),
    live: new Set<HTMLAudioElement>(),
    gone: false,
  })
  useEffect(() => {
    const s = sounds.current
    s.gone = false
    return () => {
      s.gone = true
      for (const a of s.live) a.pause()
      s.live.clear()
    }
  }, [])
  const playSound = useCallback(
    (rId: string): void => {
      const s = sounds.current
      const url = s.urls.get(rId) ?? window.slidesApi.getEffectSoundUrl(slideIndex, rId)
      s.urls.set(rId, url)
      void url.then((src) => {
        if (!src || s.gone) return
        const audio = new Audio(src)
        s.live.add(audio)
        audio.onended = () => s.live.delete(audio)
        void audio.play().catch(() => s.live.delete(audio))
      })
    },
    [slideIndex],
  )
  useEffect(() => {
    if (seenEpoch.current !== epoch) {
      seenEpoch.current = epoch
      applied.current = Math.max(Math.min(applied.current, commands.length), mediaBase)
    }
    while (applied.current < commands.length) {
      const c = commands[applied.current]!
      if (c.effect === 'sound') {
        // the presenter's own preview is silent, as its media are
        if (!muted) playSound(c.sound)
        applied.current++
        continue
      }
      const run = runs.current.get(c.sourceId)
      if (!run) {
        if (!nodes.some((n) => n.sourceId === c.sourceId)) {
          applied.current++
          continue
        }
        return
      }
      if (c.effect === 'mediaPlay') play(c.sourceId, run)
      else runMediaCommand(run, c.effect)
      applied.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commands, epoch, mediaBase, urls, nodes, muted, playSound])

  // what the list held before this slide's layer was there belongs to the slide before
  const heard = useRef<number | null>(null)
  useEffect(() => {
    const list = triggerSounds ?? []
    heard.current = heard.current == null ? list.length : Math.min(heard.current, list.length)
    while (heard.current < list.length) {
      if (!muted) playSound(list[heard.current]!)
      heard.current++
    }
  }, [triggerSounds, muted, playSound])

  // the mouse gets from the object to its bar across the edge between them
  const [over, setOver] = useState<string | null>(null)
  const leaving = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(leaving.current), [])
  const hover = (id: string) => (on: boolean) => {
    window.clearTimeout(leaving.current)
    if (on) setOver(id)
    else leaving.current = window.setTimeout(() => setOver(null), BAR_LINGER_MS)
  }

  if (!nodes.length) return null
  const toggle = (id: string, grouped: boolean) => {
    const run = runs.current.get(id)
    if (!run || (grouped && run.phase === 'playing')) return
    if (run.phase === 'ready' || run.phase === 'over') play(id, run)
    else run.toggle()
  }
  const barred = controls && over ? nodes.find((n) => n.sourceId === over) : undefined
  const barredRun = barred && runs.current.get(barred.sourceId)
  return (
    <>
      {nodes.map((n) => {
        const id = n.sourceId
        const media = urls[id]
        if (!media) return null
        const { box } = n
        const phase = phases[id] ?? 'ready'
        const live = phase === 'playing' || phase === 'paused'
        const grouped = !topLevel.has(id)
        const gone = !!hiddenIds?.has(id) && !live
        const clickable = interactive && !gone && (!grouped || !!calledIds?.has(id))
        const turn = box.rotationDeg ? `rotate(${box.rotationDeg}deg)` : ''
        const flip =
          box.flipH || box.flipV ? `scale(${box.flipH ? -1 : 1}, ${box.flipV ? -1 : 1})` : ''
        const style: React.CSSProperties = {
          position: 'absolute',
          left: box.x * k,
          top: box.y * k,
          width: box.w * k,
          height: box.h * k,
          transform: turn || undefined,
          cursor: clickable ? 'pointer' : undefined,
          pointerEvents: clickable ? undefined : 'none',
        }
        // media inside a group has no controls, as in PowerPoint
        const mouse =
          clickable && !grouped && controls
            ? { onMouseEnter: () => hover(id)(true), onMouseLeave: () => hover(id)(false) }
            : {}
        const onRun = (run: MediaRun | null) => keep(id, run)
        if (media.kind === 'video') {
          const full = live && !!media.playback?.fullScreen
          return (
            <Player
              key={id}
              media={media}
              silent={muted}
              onRun={onRun}
              style={
                full
                  ? {
                      ...style,
                      left: 0,
                      top: 0,
                      width,
                      height: slide.heightPx * k,
                      transform: undefined,
                      objectFit: 'contain',
                      background: '#000',
                      zIndex: 1,
                    }
                  : {
                      ...style,
                      ...cropped(n.srcRect),
                      objectFit: 'fill',
                      transform: `${turn} ${flip}`.trim() || undefined,
                      // its poster is what the slide shows of it until it plays
                      opacity: phase === 'ready' || gone ? 0 : undefined,
                    }
              }
              {...mouse}
              onClick={(e) => {
                e.stopPropagation()
                toggle(id, grouped)
              }}
            />
          )
        }
        const player = isCarried(media) ? null : (
          <Player media={media} silent={muted} onRun={onRun} />
        )
        if (hiddenIds?.has(id)) return <React.Fragment key={id}>{player}</React.Fragment>
        // Audio: the poster frame is drawn by the canvas; overlay a transparent click layer + play badge
        return (
          <div
            key={id}
            style={{ ...style, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            {...mouse}
            onClick={(e) => {
              e.stopPropagation()
              toggle(id, grouped)
            }}
          >
            {player}
            {/* PowerPoint shows no playback control on media inside a group */}
            {!grouped && (
              <span
                style={{
                  fontSize: Math.min(box.w, box.h) * k * 0.4,
                  lineHeight: 1,
                  opacity: 0.85,
                }}
              >
                {phase === 'playing' ? '\u23F8' : '\u25B6'}
              </span>
            )}
          </div>
        )
      })}
      {barred && barredRun && (
        <ShowMediaBar
          run={barredRun}
          left={barred.box.x * k}
          top={Math.min((barred.box.y + barred.box.h) * k, slide.heightPx * k - BAR_H)}
          width={barred.box.w * k}
          onOver={hover(barred.sourceId)}
        />
      )}
    </>
  )
}

/** OOXML media call semantics: playFrom(0.0) restarts, togglePause flips, stop rewinds. */
export function runMediaCommand(run: MediaRun, effect: MediaCommandKind): void {
  if (effect === 'mediaPlay') run.play()
  else if (effect === 'mediaPause') run.toggle()
  else run.stop()
}
