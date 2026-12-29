/**
 * Audience show window — the presenter view's external-screen full-screen playback end
 * (?mode=audience entry).
 *
 * When the main process creates this window it has already shared the presenter's document
 * session with this webContents, so read-only IPC pulls RenderSlide/animations and
 * sees the in-memory document. State is fully passive: the presenter broadcasts ShowSyncState
 * (absolute state) and this side seeks idempotently; a page turn plays the transition the
 * presenter plays (including morph tweens), ink/laser mirror the presenter.
 * Navigation input (clicks/→ etc.) is sent back for presenter arbitration (audienceNav); Esc ends
 * the whole show.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RenderFill, RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { AnimationItem, ShapeKey, ShowSyncState, ShowTiming } from '../../shared/ipc'
import { AnimatedSlideStage, useAnimPlayer } from './AnimatedSlide'
import { ShowMediaLayer } from './ShowMediaLayer'
import { useCarriedMedia } from '../show-carried-media'
import { useMorphPages, useShownSlide } from '../shown-slide'
import { useI18n } from '../i18n/locale'
import { MorphStage, morphOption } from './MorphStage'
import { needsParts, snapshotStage, TransitionCanvas, type StageShot } from './TransitionCanvas'
import { usePageTurn } from '../show-turn'
import { slideClickPoint } from '../show-keys'
import { InkLayer, type InkStroke } from './ShowInk'
import { syncPrivateFonts } from '../doc-fonts'
import { mergeBroadcastUpdate } from '../../shared/slide-update'
import { setImageSource } from '../image-loader'

/** dataUrl → HTMLImageElement (picture elements/picture fills/background images, recursing into groups and table cells) */
function useSlideImages(slides: RenderSlide[] | null): Map<string, HTMLImageElement> {
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map())
  useEffect(() => {
    if (!slides || slides.length === 0) return
    const urls = new Set<string>()
    const addFillUrl = (fill: RenderFill | undefined) => {
      if (fill && fill.kind === 'image' && fill.dataUrl) urls.add(fill.dataUrl)
    }
    const walk = (nodes: readonly RenderNode[]) => {
      for (const n of nodes) {
        if (n.type === 'picture' && n.dataUrl) urls.add(n.dataUrl)
        if ((n.type === 'shape' || n.type === 'text') && n.fill) addFillUrl(n.fill)
        if (n.type === 'group' && Array.isArray(n.children)) walk(n.children)
        if (n.type === 'table' && Array.isArray(n.cells)) {
          for (const c of n.cells) if (c.fill) addFillUrl(c.fill)
        }
      }
    }
    for (const s of slides) {
      addFillUrl(s.background)
      walk(s.nodes)
    }
    let cancelled = false
    const loaded = new Map<string, HTMLImageElement>()
    let pending = 0
    const done = () => {
      if (--pending === 0 && !cancelled && loaded.size > 0) {
        setImages((prev) => {
          const m = new Map(prev)
          for (const [k, v] of loaded) m.set(k, v)
          return m
        })
      }
    }
    urls.forEach((u) => {
      pending++
      const img = new Image()
      img.onload = () => {
        loaded.set(u, img)
        done()
      }
      img.onerror = done
      setImageSource(img, u)
    })
    return () => {
      cancelled = true
    }
  }, [slides])
  return images
}

export function AudienceView() {
  const { t } = useI18n()
  const [slides, setSlides] = useState<RenderSlide[] | null>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const images = useSlideImages(slides)
  const [sync, setSync] = useState<ShowSyncState | null>(null)
  /** The last page turn of the presenter's taken up here */
  const turnRef = useRef(0)
  const [allAnims, setAllAnims] = useState<AnimationItem[][] | null>(null)
  const [timings, setTimings] = useState<ShowTiming[] | null>(null)
  /** Set Up Show: whether the narration recorded with the slides is played */
  const [narrated, setNarrated] = useState(true)
  const keysRef = useRef<ShapeKey[][]>([])
  /** The page turn the presenter is on, as this window plays it */
  const { turn, entering, stageRef, leftRef, follow, finish } = usePageTurn(0)
  /** The page being left, from before the state that turns it was taken up */
  const shotRef = useRef<StageShot | null>(null)
  const [strokes, setStrokes] = useState<InkStroke[]>([])
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null)
  // This window is its own document: the private faces (template fonts, the user store,
  // Office cloud fonts) the editor registered must be registered here before the first draw
  const [fontsReady, setFontsReady] = useState(false)
  useEffect(() => {
    if (slides) void syncPrivateFonts().then(() => setFontsReady(true))
  }, [slides])

  // Document load: session already shared; retry covers the occasional timing where the window beats the sharing
  useEffect(() => {
    let stop = false
    const tryLoad = (attempt: number) => {
      void window.slidesApi.getRenderSlides().then((r) => {
        if (stop) return
        if (r && r.length > 0) setSlides(r)
        else if (attempt < 20) window.setTimeout(() => tryLoad(attempt + 1), 250)
      })
    }
    tryLoad(0)
    return () => {
      stop = true
    }
  }, [])

  // Mid-show edits from the presenter window arrive as shared-session broadcasts.
  // The sync cursor doesn't change on a content edit, so clear it: once the
  // reloaded animation lists land, the seek effect re-aligns the player against
  // the fresh deck instead of keeping stale animation state.
  useEffect(
    () =>
      window.slidesApi.onDeckChanged?.(({ slides: all, order }) => {
        if ((order?.length ?? all.length) === 0) return
        cursorRef.current = ''
        setSlides((current) =>
          order
            ? mergeBroadcastUpdate(current, { slides: all, order }, () => {
                void window.slidesApi
                  .getRenderSlides()
                  .then((slides) => {
                    if (slides) setSlides(slides)
                  })
                  .catch((error) => console.error('Failed to refresh audience deck:', error))
              })
            : all,
        )
      }),
    [],
  )

  useEffect(() => {
    if (!slides) return
    let cancelled = false
    void Promise.all(slides.map((_, i) => window.slidesApi.getAnimations(i))).then((lists) => {
      if (!cancelled) setAllAnims(lists)
    })
    void window.slidesApi.getShowTimings().then(
      (list) => {
        if (!cancelled) setTimings(list)
      },
      () => {},
    )
    void window.slidesApi.getShowSetup().then(
      (setup) => {
        if (!cancelled && setup) setNarrated(setup.showNarration)
      },
      () => {},
    )
    void Promise.all(slides.map((_, i) => window.slidesApi.getShapeKeys(i))).then((keys) => {
      if (!cancelled) keysRef.current = keys
    })
    return () => {
      cancelled = true
    }
  }, [slides])

  useEffect(() => {
    const offSync = window.slidesApi.onShowSync((next) => {
      const to = next.turn
      // the stage still holds the page being left: keep its picture for the transition
      if (to && !to.cut && to.nonce !== turnRef.current && to.play.kind !== 'morph') {
        shotRef.current =
          to.from == null ? null : snapshotStage(stageRef.current, needsParts(to.play.kind))
      }
      setSync(next)
    })
    const offInk = window.slidesApi.onShowInk((ev) => {
      if (ev.type === 'clear') {
        setStrokes([])
        setLaser(null)
      } else if (ev.type === 'laser') {
        setLaser(ev.x < 0 ? null : { x: ev.x, y: ev.y })
      } else if (ev.type === 'stroke-start') {
        setStrokes((ss) => [
          ...ss,
          { tool: ev.tool ?? 'pen', color: ev.color, points: [ev.x, ev.y] },
        ])
      } else if (ev.type === 'set') {
        // what the slide now on screen has: sent with every page turn
        setStrokes(ev.strokes)
      } else if (ev.type === 'stroke-move') {
        setStrokes((ss) => {
          const last = ss[ss.length - 1]
          if (!last) return ss
          return [...ss.slice(0, -1), { ...last, points: [...last.points, ev.x, ev.y] }]
        })
      }
    })
    // When mounted after the presenter's first broadcast, snapshot the current state
    void window.slidesApi.audienceReady().then((s) => {
      if (s) setSync((prev) => prev ?? s)
    })
    return () => {
      offSync()
      offInk()
    }
  }, [stageRef])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Navigation input sent back to the presenter (this side doesn't change state); Esc ends the whole show
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        window.slidesApi.audienceNav('exit')
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'Enter' ||
        e.key === 'PageDown'
      ) {
        e.preventDefault()
        window.slidesApi.audienceNav('next')
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault()
        window.slidesApi.audienceNav('prev')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const slide = sync && slides ? slides[sync.idx] : null
  const player = useAnimPlayer()
  const morph = useMorphPages(turn, slides, timings)
  const { drawn, played, hiddenIds } = useShownSlide(
    slide ?? undefined,
    sync ? timings?.[sync.idx] : undefined,
    narrated,
  )
  // the sounds of the show are heard from this window
  const carried = useCarriedMedia({
    slideIndex: sync?.idx,
    turn: turn.nonce,
    timings,
    ended: !!sync?.ended,
  })

  // Apply synced state before it is painted: animation cursor seek alignment, and the transition of a page turn
  const shownRef = useRef(-1)
  const cursorRef = useRef('')
  const firedRef = useRef('')
  useLayoutEffect(() => {
    if (!sync || !slides || !allAnims || !fontsReady) return
    const to = sync.turn
    let coming = entering
    if (to && to.nonce !== turnRef.current) {
      turnRef.current = to.nonce
      follow(sync.idx, to, shotRef.current)
      shotRef.current = null
      coming = !to.cut
      // the same page come to again starts over
      cursorRef.current = ''
      shownRef.current = -1
    } else if (to?.cut && entering) {
      finish()
      coming = false
    }
    // a step the presenter has begun since waits for this window's own transition to end
    const playing = sync.playing && !coming
    const cursor = `${sync.idx}:${sync.played}:${playing}`
    if (cursor !== cursorRef.current) {
      cursorRef.current = cursor
      // Same page: media steps reached since the last cursor still fire; a forward page turn
      // fires everything as reached; landing backwards on a played page fires nothing
      player.seek(
        allAnims[sync.idx] ?? [],
        sync.played,
        playing,
        shownRef.current === sync.idx ? 'keep' : sync.fresh ? 'fresh' : 'all',
      )
    }
    const fired = `${sync.idx}:${JSON.stringify(sync.triggers ?? {})}`
    if (firedRef.current !== fired) {
      firedRef.current = fired
      player.seekTriggers(allAnims[sync.idx] ?? [], sync.triggers ?? {})
    }
    if (shownRef.current !== sync.idx) {
      shownRef.current = sync.idx
      if (!to) finish()
      setLaser(null)
    }
    // player.seek has a stable reference
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync, slides, allAnims, fontsReady, entering])

  if (!slide || !sync || !fontsReady) {
    return <div className="slideshow" />
  }

  const fitW = Math.round(Math.min(size.w, (size.h * slide.widthPx) / slide.heightPx))
  const fitH = Math.round((fitW * slide.heightPx) / slide.widthPx)

  return (
    <div
      className="slideshow"
      onClick={(e) => {
        // a click on the slide may be on a trigger object: the presenter knows
        const box = e.currentTarget.querySelector('.ss-stagebox')?.getBoundingClientRect()
        window.slidesApi.audienceNav({
          click: box ? slideClickPoint(box, e.clientX, e.clientY) : null,
        })
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        window.slidesApi.audienceNav('prev')
      }}
    >
      {sync.ended ? (
        <div className="ss-end">{t('paneShowEnded')}</div>
      ) : (
        <div className="ss-stagebox" style={{ width: fitW, height: fitH }}>
          {morph && turn.to === sync.idx ? (
            <div key={`morph-${turn.nonce}`} className="ss-frame">
              <MorphStage
                from={morph.from}
                to={morph.to}
                fromKeys={keysRef.current[turn.from!] ?? []}
                toKeys={keysRef.current[turn.to] ?? []}
                images={images}
                width={fitW}
                durationMs={turn.play!.durationMs}
                option={morphOption(turn.play!.variant)}
                onDone={() => finish()}
              />
            </div>
          ) : (
            <div key={turn.nonce} className="ss-frame">
              <div style={{ position: 'relative', width: fitW, margin: '0 auto' }}>
                <AnimatedSlideStage
                  slide={drawn!}
                  images={images}
                  width={fitW}
                  states={player.states}
                  stageRef={(st) => (stageRef.current = st)}
                />
                <ShowMediaLayer
                  key={sync.idx}
                  slide={played!}
                  hiddenIds={hiddenIds}
                  carried={carried}
                  slideIndex={sync.idx}
                  width={fitW}
                  commands={player.mediaCmds}
                  triggerSounds={player.triggerSounds}
                  epoch={player.epoch}
                  mediaBase={player.mediaBase}
                  interactive={false}
                />
                {turn.play && (
                  <TransitionCanvas
                    play={turn.play}
                    back={turn.back}
                    prev={leftRef.current}
                    nextFrame={() => snapshotStage(stageRef.current, needsParts(turn.play?.kind))}
                    width={fitW}
                    height={fitH}
                    onDone={() => finish()}
                  />
                )}
              </div>
            </div>
          )}
          <InkLayer
            strokes={strokes}
            laser={laser}
            laserColor={sync.laserColor}
            width={fitW}
            height={fitH}
          />
        </div>
      )}
      {!sync.ended && (sync.black || sync.white) && (
        <div className={sync.black ? 'ss-black' : 'ss-white'} />
      )}
    </div>
  )
}
