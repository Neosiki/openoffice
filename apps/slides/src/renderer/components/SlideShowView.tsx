/**
 * Slide show — the full-screen playback view.
 *
 * - A black show layer covering the whole window, attempting system full screen (restored on exit)
 * - The playback sequence skips hidden slides (starting from a hidden slide still plays it)
 * - A page moved on or jumped to comes in with its transition (show-turn.ts) and plays from its
 *   beginning; effects that begin by themselves wait for the transition to end
 * - A press on ends the transition, or starts the next click step, or turns the page once none is
 *   left; one that cuts the last step short does only that. A press back undoes one step, and past
 *   the first goes back a page, which shows played through
 * - →/space/enter/PgDn/click press on; ←/PgUp press back; Home/End first/last page;
 *   B/. black screen, W/, white screen (any key or click restores); digits + Enter jump to that
 *   slide number; Esc exits; advancing past the last page shows the "end of show" black screen
 * - N/P/Backspace navigate, H plays a hidden next slide, G shows every slide, A or = puts the
 *   arrow away, Ctrl+P pen, Ctrl+I highlighter, Ctrl+E eraser, Ctrl+L laser, Ctrl+A arrow, E wipes
 *   the slide's ink, Ctrl+M hides it; Esc puts a tool down before it ends the show
 * - With a slide's "On Mouse Click" off a click plays its steps but does not turn the page
 * - Right-click opens PowerPoint's show menu; the faint buttons at the lower left do what it does
 *   without a right button
 * - Ink drawn in the show stays with its slide until the show ends, which asks whether to keep it
 * - Set Up Slide Show (`setup`): auto-advance (saved timings or a fixed interval), held while the
 *   menu/grid/blank screen/question is up; loop wraps the last slide to the first; a kiosk show
 *   answers only Esc and the slide's own links and triggers; a window show stays in the app window
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { ActionTargetOp, AnimationItem, ShapeKey, ShowTiming } from '../../shared/ipc'
import { hitTrigger } from '../animation-play'
import { AnimatedSlideStage, useAnimPlayer } from './AnimatedSlide'
import { ShowMediaLayer } from './ShowMediaLayer'
import { useI18n } from '../i18n/locale'
import { MorphStage, morphOption } from './MorphStage'
import { needsParts, snapshotStage, TransitionCanvas } from './TransitionCanvas'
import { useTransitionSound } from './use-transition-sound'
import { useCarriedMedia } from '../show-carried-media'
import { RecordingBar } from '../narration/RecordingBar'
import { useNarrationRecording, type NarrationTake } from '../narration/use-recording'
import { useMorphPages, useShownSlide } from '../shown-slide'
import { usePageTurn } from '../show-turn'
import {
  isFileLink,
  linkMove,
  openFileLink,
  playActionSound,
  stopActionSound,
  useShowObjects,
  useShowSequence,
  type ActionHit,
} from '../show-object-actions'
import { ActionFlash, type ActionFlashState } from './ActionFlash'
import { ContextMenu } from './ContextMenu'
import { SlideThumb } from '../SlideThumb'
import {
  gotoPosition,
  INITIAL_SHOW_KEYS,
  isInkPointer,
  isToolPointer,
  nextPointer,
  pushVisited,
  reduceShowKey,
  toggleScreen,
  type ShowKeyState,
  type ShowPointer,
  type ShowScreen,
} from '../show-keys'
import { buildShowMenu } from '../show-menu'
import {
  finishRehearse,
  formatClock,
  hiddenSlideAfter,
  rehearseAfterTransition,
  showAnimations,
  showClickAction,
  showTypeRules,
  startRehearse,
  switchRehearsePage,
  type CustomShow,
  type RehearseTiming,
} from '../slideshow-utils'
import { liftShowCurtain } from '../show-actions'
import { enterShowFullscreen, fullscreenIsLeaving, leaveShowFullscreen } from '../show-fullscreen'
import { usePointerRest } from '../show-pointer-rest'
import { hasInk, type ShowInk } from '../show-ink'
import { useShowInk } from '../use-show-ink'
import { InkLayer } from './ShowInk'
import { KeepInkDialog } from './KeepInkDialog'
import { ShowBar } from './ShowBar'
import {
  DEFAULT_SHOW_SETUP,
  slideAutoMs,
  useAutoAdvance,
  type ShowSetup,
} from '../show-auto-advance'

const IS_MAC = navigator.platform.toLowerCase().includes('mac')
const GRID_THUMB_W = 200
/** One notch of the wheel is one step, however many events a touchpad makes of it */
const WHEEL_STEP_MS = 250

export function SlideShowView({
  slides,
  images,
  startAt,
  onExit,
  customOrder,
  customShows,
  rehearseMode,
  onRehearseDone,
  recordMode,
  onRecordDone,
  setup = DEFAULT_SHOW_SETUP,
  onUsePresenterView,
}: {
  slides: RenderSlide[]
  images: Map<string, HTMLImageElement>
  /** Start page (original index) */
  startAt: number
  /**
   * Exit the show; lastIndex is the original index of the page dwelt on (for locating back in the
   * edit view), `ink` what is to be kept of the show's ink, by slide
   */
  onExit: (lastIndex: number, ink?: ShowInk) => void
  /** Custom show: a specified playback sequence (original indexes), replacing the default full order when non-empty */
  customOrder?: number[]
  /** The deck's custom shows, for the menu */
  customShows?: readonly CustomShow[]
  /** Rehearsal timing mode: shows a timer bar at the top and records each page's dwell time */
  rehearseMode?: boolean
  /** Rehearsal-end callback (called before onExit on exit); perPageSec is by original page index, unvisited pages are 0 */
  onRehearseDone?: (perPageSec: number[]) => void
  /** Slide Show > Record: the microphone and the time of each slide */
  recordMode?: boolean
  /** Called before onExit with the recording, which resolves once the microphone stops */
  onRecordDone?: (take: Promise<NarrationTake | null>) => void
  /** Set Up Slide Show choice for this document (ignored while rehearsing) */
  setup?: ShowSetup
  /** Hands the show over to Presenter View at the slide on screen */
  onUsePresenterView?: (lastIndex: number, ink?: ShowInk) => void
}) {
  const { t } = useI18n()
  /** Runs through once, for its times: by hand, whatever Set Up Show says, its ink not kept */
  const timed = !!rehearseMode || !!recordMode
  /** Hidden slides H brought in */
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(() => new Set())
  // Playback sequence (original indexes): hidden pages skipped (except the start page); custom shows use the given order
  const sequence = useShowSequence(slides, startAt, customOrder, revealed, customShows)
  const { order } = sequence
  const { kiosk, windowed, loop } = showTypeRules(setup, !timed)
  const [pos, setPos] = useState(() => Math.max(0, order.indexOf(startAt)))
  const [ended, setEnded] = useState(false)
  /** The page turn under way: what plays over the page come to */
  const { turn, entering, stageRef, leftRef, go, finish } = usePageTurn(order[pos] ?? startAt)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  /** False until the window covers the screen: the black root paints alone first so
   *  the window snap / tab-strip bleed relayouts stay invisible (no windowed flash) */
  const [covered, setCovered] = useState(false)
  /** Per-page transition, sound and advance settings (prefetched once when the show starts, zero IPC on page turns) */
  const [timings, setTimings] = useState<ShowTiming[] | null>(null)
  /** Per-page animation lists (also prefetched once) */
  const [allAnims, setAllAnims] = useState<AnimationItem[][] | null>(null)
  /** Per-page element Morph pairing keys (also prefetched once) */
  const keysRef = useRef<ShapeKey[][]>([])
  /** How the current page was entered: forward = initial state playing step by step, others = all-finished state */
  const navModeRef = useRef<'fresh' | 'all'>('fresh')
  /** Key state (blackout + typed digits); the screen part mirrored into state for rendering */
  const showKeysRef = useRef<ShowKeyState>(INITIAL_SHOW_KEYS)
  const [blank, setBlank] = useState<ShowScreen>('none')
  const setKeys = useCallback((k: ShowKeyState) => {
    showKeysRef.current = k
    setBlank(k.screen)
  }, [])
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const menuRef = useRef(menu)
  menuRef.current = menu
  const [grid, setGrid] = useState(false)
  const gridRef = useRef(grid)
  gridRef.current = grid
  /** The "keep your ink?" question, up while the show is still on */
  const [askKeep, setAskKeep] = useState(false)
  const askRef = useRef(askKeep)
  askRef.current = askKeep
  const [pointer, setPointerState] = useState<ShowPointer>('arrow')
  const pointerRef = useRef(pointer)
  pointerRef.current = pointer
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null)
  const laserColor = `#${setup.laserColor ?? 'FF0000'}`
  const setPointer = useCallback((p: ShowPointer) => {
    setPointerState(p)
    setLaser(null)
  }, [])
  /** Ctrl+M: the show's ink is out of sight */
  const [inkOff, setInkOff] = useState(false)
  /** S: a show that moves by itself stands still */
  const [paused, setPaused] = useState(false)
  const { idle: pointerIdle, onMouseMove: onPointerMove } = usePointerRest(pointer === 'arrow')
  /** Left button went down outside the open menu: that click only closes the menu, it must not advance */
  const menuClickRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    // the show opens on a page once these two are here: without them it would show for a moment
    // with everything on it that has yet to come in
    void window.slidesApi
      .getShowTimings()
      .catch(() => [])
      .then((list) => {
        if (!cancelled) setTimings(list)
      })
    void Promise.all(slides.map((_, i) => window.slidesApi.getAnimations(i)))
      .catch(() => [])
      .then((lists) => {
        if (!cancelled) setAllAnims(lists)
      })
    void Promise.all(slides.map((_, i) => window.slidesApi.getShapeKeys(i))).then((keys) => {
      if (!cancelled) keysRef.current = keys
    })
    return () => {
      cancelled = true
    }
  }, [slides])

  const slide = slides[order[pos]!]
  const player = useAnimPlayer()

  // ── Rehearsal timing: start timing the first page on entry; accumulate the previous page's dwell on turn; redraw the timer bar every 500ms ──
  const rehearseRef = useRef<RehearseTiming | null>(null)
  const [, setRehearseTick] = useState(0)
  useEffect(() => {
    if (!rehearseMode) return
    rehearseRef.current = startRehearse(slides.length, order[pos] ?? startAt, Date.now())
    const h = window.setInterval(() => setRehearseTick((n) => n + 1), 500)
    return () => window.clearInterval(h)
    // Initialize only once on entering the show (slides/order don't change during the show)
  }, [rehearseMode]) // eslint-disable-line react-hooks/exhaustive-deps
  const curIdx = order[pos]
  useEffect(() => {
    const t = rehearseRef.current
    if (t && curIdx != null && curIdx !== t.currentIndex) {
      rehearseRef.current = switchRehearsePage(t, curIdx, Date.now(), entering)
    }
  }, [curIdx]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = rehearseRef.current
    if (!t) return
    // a transition replayed into the slide already showing has no page turn to mark it
    if (!entering) rehearseRef.current = rehearseAfterTransition(t, Date.now())
    else if (!t.entering)
      rehearseRef.current = switchRehearsePage(t, t.currentIndex, Date.now(), true)
  }, [entering])

  // The slide the show opens on comes in as any other does, out of black
  const ready = covered && timings != null && allAnims != null
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!ready || open || curIdx == null) return
    setOpen(true)
    go({ to: curIdx, from: null, transition: timings?.[curIdx]?.transition })
  }, [ready, open, curIdx, timings, go])

  // Load the page's animations on every turn (forward = initial state, back = finished state),
  // before it is painted: what has yet to come in must not show
  useLayoutEffect(() => {
    if (!open || curIdx == null) return
    player.load(showAnimations(allAnims?.[curIdx] ?? [], setup), navModeRef.current, {
      clickable: true,
      held: entering,
    })
  }, [allAnims, turn.nonce, open, player.load]) // eslint-disable-line react-hooks/exhaustive-deps
  // effects that begin by themselves wait for the transition to end
  useLayoutEffect(() => {
    if (!entering) player.begin()
  }, [entering, player.epoch, player.begin]) // eslint-disable-line react-hooks/exhaustive-deps

  useTransitionSound(open ? curIdx : undefined, timings, navModeRef, turn.nonce, ended)
  const recording = useNarrationRecording(!!recordMode, curIdx, ended)
  const carried = useCarriedMedia({ slideIndex: curIdx, turn: turn.nonce, timings, ended })

  const ink = useShowInk(
    curIdx,
    slide ? slide.heightPx / slide.widthPx : 9 / 16,
    undefined,
    setup.penColor,
  )
  const { eraseAll } = ink
  const releaseRef = useRef(ink.release)
  releaseRef.current = ink.release

  /** Set by Presenter View: the show ends into it and leaves the screen covered */
  const keepFsRef = useRef(false)
  /** Leaves the show; `kept` is the ink to be kept */
  const leaveRef = useRef((_kept?: ShowInk) => {})
  leaveRef.current = (kept) => {
    const last = order[Math.min(pos, order.length - 1)] ?? startAt
    // Rehearsal mode: report each page's dwell seconds before exit (ref nulled to prevent duplicate fullscreenchange triggers)
    const t = rehearseRef.current
    if (rehearseMode && onRehearseDone && t) {
      rehearseRef.current = null
      onRehearseDone(finishRehearse(t, Date.now()))
    }
    if (recordMode) onRecordDone?.(recording.finish())
    if (keepFsRef.current && onUsePresenterView) onUsePresenterView(last, kept)
    else onExit(last, kept)
  }
  /** Ends the show; one that was drawn on asks about its ink first, with the show still up */
  const exitRef = useRef(() => {})
  exitRef.current = () => {
    if (askRef.current) return
    if (timed || !hasInk(ink.ink)) {
      leaveRef.current()
      return
    }
    releaseRef.current()
    setPointer('arrow')
    setMenu(null)
    setAskKeep(true)
  }

  // System full screen: requested on entering the show; exiting/user leaving full screen ends the show.
  // Entry is detected from the fullscreenchange event, not the requestFullscreen promise: inside the
  // shell's WebContentsView the promise can stay pending/reject even though fullscreen engaged, which
  // left the show mounted after Esc (fullscreen gone, show still covering the window).
  useEffect(() => {
    if (windowed) {
      setSize({ w: window.innerWidth, h: window.innerHeight })
      setCovered(true)
      return () => liftShowCurtain()
    }
    const enter = () => {
      if (!IS_MAC) enterShowFullscreen()
    }
    // not from the show that just ended: its full screen is on the way out
    let stale = fullscreenIsLeaving()
    // already-fullscreen mounts (presenter view handing off to the normal show
    // keeps fullscreen) never get a fullscreenchange, so seed from current state
    let entered = !!document.fullscreenElement && !stale
    let exitTimer = 0
    let alive = true
    // The IPC covers the screen in one main-side call (tab-strip bleed + macOS
    // simpleFullScreen snap — no Space animation), all hidden behind this
    // component's black root; the slide is revealed only once the viewport really
    // reached screen size (500ms cap for stale preloads / unfullscreenable windows),
    // so it never lays out at the pre-snap size and re-jumps. On macOS HTML
    // fullscreen is skipped — it would only re-trigger the animated native
    // fullscreen. Stale preloads lack the API and keep the old animated behavior.
    const snapped = window.slidesApi.setShowFullScreen?.(true) ?? Promise.resolve()
    void snapped
      .catch(() => {})
      .then(() => {
        enter()
        // Covered = the viewport spans the WHOLE screen, width and height (the
        // bleed-only intermediate differs in height, a full-width window in
        // height too — no partial state passes both). window.screen tracks the
        // display the window is on, so narrower secondary displays settle at
        // their own size. Deadline covers stale preloads that never snap.
        const deadline = performance.now() + 500
        const reveal = () => {
          if (!alive) return
          const w = window.innerWidth
          const h = window.innerHeight
          const settled = w >= screen.width && h >= screen.height
          if (!settled && performance.now() < deadline) {
            requestAnimationFrame(reveal)
            return
          }
          setSize({ w, h })
          setCovered(true)
        }
        requestAnimationFrame(reveal)
      })
    const onFsChange = () => {
      if (document.fullscreenElement) {
        entered = true
        window.clearTimeout(exitTimer)
        return
      }
      if (stale) {
        // the request made meanwhile found the document still full screen and did nothing
        stale = false
        enter()
        return
      }
      if (!entered) return
      // Grace window before ending the show: a strict-mode remount briefly drops
      // fullscreen (previous cleanup's exitFullscreen) and re-enters right away —
      // only a loss that sticks means the user actually left fullscreen.
      window.clearTimeout(exitTimer)
      exitTimer = window.setTimeout(() => {
        if (!document.fullscreenElement) exitRef.current()
      }, 150)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => {
      alive = false
      window.clearTimeout(exitTimer)
      document.removeEventListener('fullscreenchange', onFsChange)
      // Presenter View takes the screen over as it is
      if (!keepFsRef.current) {
        leaveShowFullscreen()
        void window.slidesApi.setShowFullScreen?.(false)
      }
      liftShowCurtain()
    }
    // the show type is fixed for the run of the show
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The click-time curtain (dropped in show-actions before this component mounted)
  // is only needed until the show reveals — its own black root covers from there on
  useEffect(() => {
    if (covered) liftShowCurtain()
  }, [covered])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** Play-order positions left behind by navigation ("Last Viewed" walks it back) */
  const visitedRef = useRef<number[]>([])
  /**
   * 'on' plays the page from its beginning, with its transition; 'back' steps back out of this
   * one, whose transition runs back from its end; 'show' shows the page as it is when played through
   */
  const goTo = useCallback(
    (
      nextPos: number,
      how: 'on' | 'back' | 'show',
      fromHistory = false,
      inOrder: readonly number[] = order,
    ) => {
      const target = inOrder[nextPos]
      if (target == null) return
      if (nextPos !== pos && !fromHistory) visitedRef.current = pushVisited(visitedRef.current, pos)
      navModeRef.current = how === 'on' ? 'fresh' : 'all'
      setLaser(null)
      const current = order[pos]
      const whose = how === 'on' ? target : how === 'back' ? current : undefined
      go({
        to: target,
        from: current ?? null,
        transition: whose == null ? null : timings?.[whose]?.transition,
        back: how === 'back',
      })
      setPos(nextPos)
    },
    [order, pos, timings, go],
  )

  /** Out of a custom show a link or the menu led to, back to the slide it was entered from */
  const { leave: leaveShow, returnSlide } = sequence
  const backFromShow = useCallback((): boolean => {
    const back = leaveShow()
    if (!back) return false
    visitedRef.current = back.visited
    setEnded(false)
    goTo(back.pos, 'show', true, back.order)
    return true
  }, [leaveShow, goTo])

  const lastViewed = useCallback(() => {
    const p = visitedRef.current.pop()
    if (p == null) {
      backFromShow()
      return
    }
    setEnded(false)
    goTo(p, 'show', true)
  }, [goTo, backFromShow])

  /** What a press on or back does before it can move the page: ends the transition, or steps the page's effects */
  const playOn = useCallback((): boolean => {
    if (entering) {
      finish(true)
      return true
    }
    return player.advance()
  }, [entering, finish, player.advance]) // eslint-disable-line react-hooks/exhaustive-deps
  const playBack = useCallback((): boolean => {
    if (entering) {
      finish(true)
      return true
    }
    return player.retreat()
  }, [entering, finish, player.retreat]) // eslint-disable-line react-hooks/exhaustive-deps

  const next = useCallback(() => {
    if (ended) {
      exitRef.current()
      return
    }
    if (playOn()) return
    if (pos < order.length - 1) goTo(pos + 1, 'on')
    // Show and return: the custom show's end is the link's slide
    else if (returnSlide != null) backFromShow()
    else if (loop) goTo(0, 'on')
    else setEnded(true)
  }, [ended, pos, order.length, goTo, playOn, loop, returnSlide, backFromShow])

  const prev = useCallback(() => {
    if (ended) {
      setEnded(false)
      return
    }
    if (playBack()) return
    if (pos > 0) goTo(pos - 1, 'back')
  }, [ended, pos, goTo, playBack])

  // H: the hidden slide joins the play order right after this one, then the show moves onto it
  const revealRef = useRef<number | null>(null)
  const { customOrder: seq } = sequence
  const showHidden = useCallback(() => {
    const cur = order[pos]
    const idx = cur == null || ended ? null : hiddenSlideAfter(slides, cur, order, seq)
    if (idx == null) return
    revealRef.current = idx
    setRevealed((r) => new Set(r).add(idx))
  }, [order, pos, ended, slides, seq])
  useEffect(() => {
    const idx = revealRef.current
    if (idx == null) return
    revealRef.current = null
    const p = order.indexOf(idx)
    if (p < 0) return
    visitedRef.current = visitedRef.current.map((v) => (v >= p ? v + 1 : v))
    goTo(p, 'on')
    // once for each slide revealed, on the order that now holds it
  }, [order]) // eslint-disable-line react-hooks/exhaustive-deps

  // Links and Action Settings: a click on an object that has one follows it instead of moving the
  // show on; slide links go to that page, URLs open in the browser, files ask first
  const objects = useShowObjects(slides)
  const { enter: enterShow } = sequence
  const playCustomShow = useCallback(
    (show: { id: number; return?: boolean }) => {
      const into = enterShow(show, pos, visitedRef.current)
      if (!into) return
      visitedRef.current = []
      setEnded(false)
      goTo(into.pos, 'on', true, into.order)
    },
    [enterShow, pos, goTo],
  )
  const followLink = useCallback(
    (target: ActionTargetOp) => {
      if (isFileLink(target)) {
        openFileLink(target)
        return
      }
      if (target.kind === 'customshow') {
        playCustomShow(target)
        return
      }
      const move = linkMove(target, order, pos)
      if (!move) return
      if (move.type === 'goto') {
        setEnded(false)
        goTo(move.pos, 'on')
      } else if (move.type === 'lastViewed') lastViewed()
      else if (move.type === 'end') exitRef.current()
      // Electron routes window.open to the system browser (setWindowOpenHandler denies in-app windows)
      else window.open(move.url, '_blank', 'noreferrer')
    },
    [order, goTo, pos, lastViewed, playCustomShow],
  )
  const [flash, setFlash] = useState<ActionFlashState | null>(null)
  /** The object the pointer is on, and whether one it comes onto may act */
  const hoverRef = useRef<{ on: string | null; armed: boolean }>({ on: null, armed: true })
  useEffect(() => {
    setFlash(null)
    hoverRef.current.on = null
  }, [turn.nonce])
  useEffect(() => stopActionSound, [])
  const runAction = (hit: ActionHit) => {
    if (curIdx != null) playActionSound(curIdx, hit.action)
    if (hit.action.highlight) setFlash({ box: hit.box, nonce: performance.now() })
  }
  /** Where on the slide the mouse is, 0..1 across and down it */
  const slidePoint = (e: React.MouseEvent<HTMLElement>): { x: number; y: number } => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1) }
  }
  /** The trigger object under a click (topmost, shown), or null */
  const triggerAt = (e: React.MouseEvent<HTMLElement>): string | null => {
    if (!slide || player.triggerIds.size === 0) return null
    const rect = e.currentTarget.getBoundingClientRect()
    const kx = slide.widthPx / rect.width
    return hitTrigger(
      slide.nodes,
      (e.clientX - rect.left) * kx,
      (e.clientY - rect.top) * kx,
      player.triggerIds,
      player.states,
    )
  }

  // Keyboard navigation (capture beats the editor's generic shortcuts). The menu owns
  // Escape while open; the slide grid closes on Escape instead of ending the show.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the menu and the question about the ink have the keys while they are up
      if (menuRef.current || askRef.current) return
      if (gridRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setGrid(false)
        }
        return
      }
      const r = reduceShowKey(showKeysRef.current, e.key, e)
      if (!r) return
      e.preventDefault()
      if (kiosk && r.action.type !== 'exit') return
      setKeys(ended ? { ...r.state, screen: 'none' } : r.state)
      switch (r.action.type) {
        case 'exit':
          // a tool in hand is put down first
          if (isToolPointer(pointerRef.current)) {
            setPointer('arrow')
            return
          }
          // the question this may raise closes on Esc too: this Esc is spent
          e.stopPropagation()
          exitRef.current()
          return
        case 'nextHidden':
          showHidden()
          return
        case 'eraseInk':
          eraseAll()
          return
        case 'toggleInk':
          setInkOff((off) => !off)
          return
        case 'seeAll':
          setGrid(true)
          return
        case 'pause':
          setPaused((on) => !on)
          return
        case 'pointer':
          if (!windowed) setPointer(nextPointer(pointerRef.current, r.action.mode))
          return
        case 'next':
          next()
          return
        case 'prev':
          prev()
          return
        case 'first':
          setEnded(false)
          goTo(0, 'on')
          return
        case 'last':
          setEnded(false)
          goTo(order.length - 1, 'on')
          return
        case 'goto': {
          const p = gotoPosition(r.action.slideNumber, order)
          if (p == null) return
          setEnded(false)
          goTo(p, 'on')
          return
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [next, prev, goTo, order, ended, setKeys, kiosk, windowed, setPointer, showHidden, eraseAll])

  // A turn of the wheel steps the show, as a press of the arrow keys does
  const wheelRef = useRef(0)
  const onWheel = (e: React.WheelEvent) => {
    if (kiosk || menu || grid || askKeep || !open || e.ctrlKey) return
    const now = performance.now()
    if (Math.abs(e.deltaY) < 4 || now - wheelRef.current < WHEEL_STEP_MS) return
    wheelRef.current = now
    if (showKeysRef.current.screen !== 'none') setKeys(INITIAL_SHOW_KEYS)
    else if (e.deltaY > 0) next()
    else prev()
  }

  // Set Up Slide Show auto-advance: plays the slide's click steps, then turns the page
  useAutoAdvance(
    {
      slideMs: timed || curIdx == null ? null : slideAutoMs(setup, timings?.[curIdx]?.advanceMs),
      held: !open || entering || menu != null || grid || askKeep || paused || blank !== 'none',
      ended,
      playing: player.playing,
      stepsMs: player.stepsMs,
    },
    `${turn.nonce}|${player.epoch}|${ended}`,
    (kind) => {
      if (kind === 'step') player.advance()
      else next()
    },
  )

  const onRootClick = (e: React.MouseEvent) => {
    if (askKeep || (e.target as Element).closest('.ctx-menu, .ss-grid, .modal-backdrop')) return
    // a kiosk show moves by itself: only the slide's own links and triggers take a click
    if (kiosk) return
    if (showKeysRef.current.screen !== 'none') {
      setKeys(INITIAL_SHOW_KEYS)
      return
    }
    // "On Mouse Click" off: a click still plays this page's click animations, but does not turn the page
    const on = curIdx == null ? undefined : timings?.[curIdx]?.advanceOnClick
    if (showClickAction(on, ended) === 'steps') playOn()
    else next()
  }

  const calledIds = useMemo(
    () => new Set(curIdx == null ? [] : timings?.[curIdx]?.mediaCallIds),
    [timings, curIdx],
  )
  const morph = useMorphPages(turn, slides, timings)
  const { drawn, played, hiddenIds } = useShownSlide(
    slide,
    curIdx == null ? undefined : timings?.[curIdx],
    // what is being recorded takes the place of what was
    setup.showNarration && !recordMode,
  )
  const inkPoint = (e: React.PointerEvent): { x: number; y: number } => {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1))),
    }
  }
  if (!slide) return null
  const fitW = Math.round(Math.min(size.w, (size.h * slide.widthPx) / slide.heightPx))
  // Rehearsal timer bar values: current page dwell (including earlier revisit accumulation) + total elapsed
  const rehearse = rehearseRef.current
  const sinceEntered = rehearse && !rehearse.entering ? Date.now() - rehearse.enteredAt : 0
  const rehearseCurMs = rehearse
    ? (rehearse.perPageMs[rehearse.currentIndex] ?? 0) + sinceEntered
    : 0
  const rehearseTotalMs = rehearse
    ? rehearse.perPageMs.reduce((a, b) => a + b, 0) + sinceEntered
    : 0

  const menuItems = menu
    ? buildShowMenu(
        t,
        {
          pos,
          count: order.length,
          ended,
          pending: player.pending,
          stepped: player.played > 0 || player.playing,
          hasLastViewed: visitedRef.current.length > 0 || sequence.linked,
          screen: blank,
          customShows: customShows ?? [],
          pointer,
          hasInk: ink.strokes.length > 0,
          inkOff,
          inkColor: ink.colors[pointer === 'highlighter' ? 'highlighter' : 'pen'],
          paused,
          moves: slideAutoMs(setup, timings?.[curIdx ?? -1]?.advanceMs) != null && !timed,
          windowed,
        },
        {
          next,
          prev,
          lastViewed,
          seeAll: () => setGrid(true),
          setScreen: (sc) => {
            if (!ended) setKeys(toggleScreen(showKeysRef.current, sc))
          },
          playShow: (id) => playCustomShow({ id: Number(id) }),
          setPointer,
          setInkColor: (color) => {
            ink.setColor(pointer === 'highlighter' ? 'highlighter' : 'pen', color)
            // a colour picked with no tool in hand is for the pen
            if (!isInkPointer(pointer)) setPointer('pen')
          },
          eraseInk: ink.eraseAll,
          toggleInk: () => setInkOff((off) => !off),
          togglePause: () => setPaused((on) => !on),
          end: () => exitRef.current(),
          ...(onUsePresenterView && !windowed && !timed
            ? {
                usePresenterView: () => {
                  keepFsRef.current = true
                  exitRef.current()
                },
              }
            : {}),
        },
      )
    : null

  return (
    <div
      className={`slideshow${pointer === 'hidden' ? ' ss-pointer-hidden' : ''}${
        pointer === 'arrow' && pointerIdle && !menu && !grid && !askKeep ? ' ss-pointer-idle' : ''
      }`}
      onClick={onRootClick}
      onMouseMove={onPointerMove}
      onWheel={onWheel}
      onMouseDownCapture={(e) => {
        menuClickRef.current =
          menu != null && e.button === 0 && !(e.target as Element).closest('.ctx-menu')
      }}
      onClickCapture={(e) => {
        if (!menuClickRef.current) return
        menuClickRef.current = false
        e.stopPropagation()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (!covered || grid || askKeep || kiosk) return
        setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      {!open ? null : ended ? (
        <div className="ss-end">{t('paneShowEndedClick')}</div>
      ) : (
        <>
          {morph ? (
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
              <div
                style={{ position: 'relative', width: fitW, margin: '0 auto' }}
                onClick={(e) => {
                  // a click while the page comes in only brings it in: it bubbles to the root onClick
                  if (entering) return
                  const on = objects.clickAt(curIdx!, slide, slidePoint(e), player.states)
                  if (on) {
                    // a sound or a highlight alone: the click is the object's, not a page turn
                    e.stopPropagation()
                    if (on.hit) runAction(on.hit)
                    if (on.link) followLink(on.link)
                    return
                  }
                  const trigger = triggerAt(e)
                  // anywhere else the click bubbles to the root onClick → next step/page
                  if (trigger && player.fire(trigger)) e.stopPropagation()
                }}
                onMouseMove={(e) => {
                  if (entering) {
                    e.currentTarget.style.cursor = ''
                    return
                  }
                  const at = slidePoint(e)
                  const over = objects.hoverAt(curIdx!, slide, at, player.states)
                  const mouse = hoverRef.current
                  // after a jump the pointer has to leave the objects it rests on before one acts
                  // again, or jumps would chain from slide to slide
                  if (!over) mouse.armed = true
                  else if (mouse.armed && over.sourceId !== mouse.on) {
                    runAction(over)
                    if (over.action.link) {
                      mouse.armed = false
                      followLink(over.action.link)
                    }
                  }
                  mouse.on = over?.sourceId ?? null
                  const live = objects.clickAt(curIdx!, slide, at, player.states) || triggerAt(e)
                  e.currentTarget.style.cursor = live ? 'pointer' : ''
                }}
              >
                <AnimatedSlideStage
                  slide={drawn!}
                  images={images}
                  width={fitW}
                  states={player.states}
                  stageRef={(st) => (stageRef.current = st)}
                />
                <ShowMediaLayer
                  key={order[pos]!}
                  slide={played!}
                  hiddenIds={hiddenIds}
                  carried={carried}
                  controls={setup.mediaControls && !kiosk}
                  slideIndex={order[pos]!}
                  width={fitW}
                  commands={player.mediaCmds}
                  triggerSounds={player.triggerSounds}
                  calledIds={calledIds}
                  epoch={player.epoch}
                  mediaBase={player.mediaBase}
                />
                {turn.play && (
                  <TransitionCanvas
                    play={turn.play}
                    back={turn.back}
                    prev={leftRef.current}
                    nextFrame={() => snapshotStage(stageRef.current, needsParts(turn.play?.kind))}
                    width={fitW}
                    height={Math.round((fitW * slide.heightPx) / slide.widthPx)}
                    onDone={() => finish()}
                  />
                )}
                <ActionFlash
                  flash={flash}
                  slideWidth={slide.widthPx}
                  slideHeight={slide.heightPx}
                  onDone={() => setFlash(null)}
                />
                <InkLayer
                  strokes={inkOff ? [] : ink.strokes}
                  laser={laser}
                  laserColor={laserColor}
                  width={fitW}
                  height={Math.round((fitW * slide.heightPx) / slide.widthPx)}
                />
                {blank === 'none' && isToolPointer(pointer) && (
                  <div
                    className={`ss-ink-input ss-ink-${pointer}`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      if (!isInkPointer(pointer) || e.button !== 0) return
                      e.currentTarget.setPointerCapture(e.pointerId)
                      setInkOff(false)
                      const p = inkPoint(e)
                      ink.press(pointer, p.x, p.y)
                    }}
                    onPointerMove={(e) => {
                      const p = inkPoint(e)
                      if (pointer === 'laser') setLaser(p)
                      else if (isInkPointer(pointer)) ink.drag(pointer, p.x, p.y)
                    }}
                    onPointerUp={ink.release}
                    onPointerCancel={ink.release}
                    onPointerLeave={() => setLaser(null)}
                  />
                )}
              </div>
            </div>
          )}
          {rehearseMode && rehearse && (
            <div className="ss-rehearse" data-tip={t('paneShowRehearseTip')}>
              <span className="ss-rehearse-cur">⏱ {formatClock(rehearseCurMs)}</span>
              <span className="ss-rehearse-total">
                {t('paneShowRehearseTotal', { time: formatClock(rehearseTotalMs) })}
              </span>
            </div>
          )}
          {recordMode && (
            <RecordingBar
              phase={recording.phase}
              slideElapsedMs={recording.slideElapsedMs}
              elapsedMs={recording.elapsedMs}
              onTogglePause={recording.togglePause}
            />
          )}
          <div className="ss-counter">
            {pos + 1} / {order.length}
          </div>
          {blank !== 'none' && <div className={blank === 'black' ? 'ss-black' : 'ss-white'} />}
        </>
      )}
      {grid && (
        <div
          className="ss-grid"
          onClick={(e) => {
            e.stopPropagation()
            setGrid(false)
          }}
        >
          {order.map((idx, p) => (
            <button
              key={p}
              className={`ss-grid-item${p === pos ? ' ss-grid-cur' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                setGrid(false)
                setEnded(false)
                goTo(p, 'on')
              }}
            >
              <SlideThumb slide={slides[idx]!} images={images} width={GRID_THUMB_W} />
              <span className="ss-grid-num">{idx + 1}</span>
            </button>
          ))}
        </div>
      )}
      {open && !kiosk && !menu && !grid && !askKeep && blank === 'none' && (
        <ShowBar
          idle={pointerIdle || pointer === 'hidden'}
          pointer={pointer}
          tools={!windowed}
          onPrev={prev}
          onNext={next}
          onPointer={setPointer}
          onSeeAll={() => setGrid(true)}
          onMenu={(x, y) => setMenu({ x, y })}
        />
      )}
      {askKeep && (
        <KeepInkDialog
          onDiscard={() => leaveRef.current()}
          onKeep={() => leaveRef.current(ink.ink)}
        />
      )}
      {menu && menuItems && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}
    </div>
  )
}
