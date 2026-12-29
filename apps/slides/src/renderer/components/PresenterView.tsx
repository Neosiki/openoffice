/**
 * Presenter view for slide shows.
 *
 * Multi-screen: on entry the main process detects displays and opens a full-screen audience
 * show window (AudienceView) on the external screen. This view is the only driver — page
 * number/animation cursor/blackout/ink are all broadcast over IPC (absolute state, the audience
 * side seeks idempotently), and audience clicks/keys are sent back here for arbitration.
 * Single screen: this window only.
 *
 * Layout: top bar (end show/swap displays/switch to normal show),
 * left column timer (pause/reset) + clock → big frame → toolbar (pen/highlighter/eraser/laser/
 * clear ink/blackout)
 * + page progress navigation, right column next-slide preview + notes (adjustable font size;
 * the splitter between the frame and the column drags or arrow-keys its width, remembered per
 * install), bottom full-width thumbnail strip with click-to-jump.
 * Keyboard: →/space/enter/PgDn next step; ←/PgUp step back; Home/End first/last; B/. black
 * screen, W/, white screen; digits + Enter go to that slide number; Esc exit; the pointer's keys
 * as in SlideShowView, and so are steps, transitions, page turns and what becomes of the ink.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type {
  ActionTargetOp,
  AnimationItem,
  ShapeKey,
  ShowSyncState,
  ShowTiming,
} from '../../shared/ipc'
import { hitTrigger } from '../animation-play'
import { AnimatedSlideStage, useAnimPlayer } from './AnimatedSlide'
import { ShowMediaLayer } from './ShowMediaLayer'
import { MorphStage, morphOption } from './MorphStage'
import { needsParts, snapshotStage, TransitionCanvas } from './TransitionCanvas'
import { useTransitionSound } from './use-transition-sound'
import { useMorphPages, useShownSlide } from '../shown-slide'
import { turnSyncOf, usePageTurn, type PageTurn } from '../show-turn'
import { showAnimations, showClickAction, type CustomShow } from '../slideshow-utils'
import {
  isFileLink,
  linkMove,
  openFileLink,
  playActionSound,
  stopActionSound,
  useShowObjects,
  useShowSequence,
} from '../show-object-actions'
import { ActionFlash, type ActionFlashState } from './ActionFlash'
import { useI18n } from '../i18n/locale'
import { SlideThumb } from '../SlideThumb'
import { InkLayer } from './ShowInk'
import { KeepInkDialog } from './KeepInkDialog'
import { useShowInk } from '../use-show-ink'
import { hasInk, type ShowInk } from '../show-ink'
import { enterShowFullscreen, fullscreenIsLeaving, leaveShowFullscreen } from '../show-fullscreen'
import { IconEraser, IconHighlighterPen, IconPen, IconShowLaser } from './icons'
import {
  gotoPosition,
  INITIAL_SHOW_KEYS,
  isInkPointer,
  isToolPointer,
  nextPointer,
  pushVisited,
  reduceAudienceNav,
  reduceShowKey,
  slideClickPoint,
  toggleScreen,
  type ShowKeyState,
  type ShowPointer,
  type ShowScreen,
} from '../show-keys'
import { liftShowCurtain } from '../show-actions'
import {
  DEFAULT_SHOW_SETUP,
  slideAutoMs,
  useAutoAdvance,
  type ShowSetup,
} from '../show-auto-advance'
import {
  clampPresenterSideW,
  parsePresenterSideW,
  presenterNextThumbW,
  presenterSideMaxW,
  presenterSideWAtPointer,
  presenterSideWForKey,
  PRESENTER_SIDE_W_DEFAULT,
  PRESENTER_SIDE_W_KEY,
  PRESENTER_SIDE_W_MIN,
} from '../presenter-layout'
import { startSideDrag } from '../presenter-side-drag'

/** Layout constants (aligned with styles.css); the side column's width lives in presenter-layout.ts */
const IS_MAC = navigator.platform.toLowerCase().includes('mac')
const TOP_H = 44
const TIMER_H = 40
const BOTTOM_H = 56
const FILM_H = 118

/** H has no place here: PowerPoint leaves it out of Presenter View */
const NONE_REVEALED: ReadonlySet<number> = new Set()

/** The toolbar's tools, in the order of the show menu's */
const TOOLS = [
  ['pen', IconPen, 'panePresenterPen'],
  ['highlighter', IconHighlighterPen, 'paneShowMenuPointerHighlighter'],
  ['eraser', IconEraser, 'paneShowMenuPointerEraser'],
  ['laser', IconShowLaser, 'panePresenterLaser'],
] as const

/** Elapsed show seconds → mm:ss (past 1 hour minutes keep accumulating) */
function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Keys the focused splitter keeps for itself (presenterSideWForKey) */
const SPLITTER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

function fmtWallClock(): string {
  const d = new Date()
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function PresenterView({
  slides,
  images,
  startAt,
  customOrder,
  customShows,
  onExit,
  onUseSlideShow,
  setup = DEFAULT_SHOW_SETUP,
}: {
  slides: RenderSlide[]
  images: Map<string, HTMLImageElement>
  /** Start page (original index) */
  startAt: number
  /** The slides played, in their order, when not all of them (original indexes) */
  customOrder?: number[]
  /** The deck's custom shows, for actions that lead to one */
  customShows?: readonly CustomShow[]
  /**
   * Exit presenter view; lastIndex is the original index of the page dwelt on (for locating back in
   * the edit view), `ink` what is to be kept of the show's ink
   */
  onExit: (lastIndex: number, ink?: ShowInk) => void
  /** "Switch to normal show": exit this view and start a normal show from lastIndex */
  onUseSlideShow?: (lastIndex: number, ink?: ShowInk) => void
  /** Set Up Slide Show choice for this document */
  setup?: ShowSetup
}) {
  const { t } = useI18n()
  // Playback sequence (original indexes): hidden pages skipped; the start page kept even if hidden (consistent with SlideShowView)
  const sequence = useShowSequence(slides, startAt, customOrder, NONE_REVEALED, customShows)
  const { order } = sequence
  const [pos, setPos] = useState(() => Math.max(0, order.indexOf(startAt)))
  const [ended, setEnded] = useState(false)
  /** Key state (blackout + typed digits); the screen part mirrored into state for rendering/sync */
  const showKeysRef = useRef<ShowKeyState>(INITIAL_SHOW_KEYS)
  const [blank, setBlank] = useState<ShowScreen>('none')
  const setKeys = useCallback((k: ShowKeyState) => {
    showKeysRef.current = k
    setBlank(k.screen)
  }, [])
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  /** Children stay hidden (black root only) until the snap's resize settled — same
   *  windowed-flash guard as SlideShowView's covered gate */
  const [covered, setCovered] = useState(false)
  /** Per-page animation lists + notes (prefetched once on entry, zero IPC on page turns) */
  const [allAnims, setAllAnims] = useState<AnimationItem[][] | null>(null)
  const [allNotes, setAllNotes] = useState<string[]>([])
  /** Per-page transition, sound and advance settings (prefetched once) */
  const [timings, setTimings] = useState<ShowTiming[] | null>(null)
  /** Per-page element Morph pairing keys (prefetched once) */
  const keysRef = useRef<ShapeKey[][]>([])
  /** How the current page was entered: forward = initial state playing step by step, others = all-finished state */
  const navModeRef = useRef<'fresh' | 'all'>('fresh')
  /** Whether an external audience window was opened (swap-displays button availability) */
  const [hasAudience, setHasAudience] = useState(false)

  // ── Timer (pausable/resettable) and clock ──────────────────────────────────
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [clock, setClock] = useState(fmtWallClock)
  useEffect(() => {
    if (paused) return
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [paused])
  useEffect(() => {
    const t = window.setInterval(() => setClock(fmtWallClock()), 10_000)
    return () => window.clearInterval(t)
  }, [])

  // ── Notes font size ──────────────────────────────────────────────────
  const [noteSize, setNoteSize] = useState(15)

  // ── Side column width (splitter between the frame and the notes) ─────────────
  /** The width the presenter chose; drawn clamped to the window, so a small screen keeps the choice */
  const [preferredSideW, setPreferredSideW] = useState(() =>
    parsePresenterSideW(localStorage.getItem(PRESENTER_SIDE_W_KEY)),
  )
  const bodyRef = useRef<HTMLDivElement>(null)
  const rememberSideW = useCallback((w: number) => {
    setPreferredSideW(w)
    localStorage.setItem(PRESENTER_SIDE_W_KEY, String(Math.round(w)))
  }, [])
  /** Ends a splitter drag still running when the view goes away (Esc mid-drag) */
  const endSideDragRef = useRef<(() => void) | null>(null)
  useEffect(() => () => endSideDragRef.current?.(), [])

  // ── Ink/laser pointer ───────────────────────────────────────────────
  const [tool, setToolState] = useState<ShowPointer>('arrow')
  const toolRef = useRef(tool)
  toolRef.current = tool
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null)
  const laserColor = `#${setup.laserColor ?? 'FF0000'}`
  const stageboxRef = useRef<HTMLDivElement>(null)
  const laserSentAtRef = useRef(0)
  const laserOff = useCallback(() => {
    setLaser(null)
    window.slidesApi.presenterInk({ type: 'laser', x: -1, y: -1 })
  }, [])
  const setTool = useCallback(
    (next: ShowPointer) => {
      setToolState(next)
      laserOff()
    },
    [laserOff],
  )
  /** The "keep your ink?" question, up while the show is still on */
  const [askKeep, setAskKeep] = useState(false)
  const askRef = useRef(askKeep)
  askRef.current = askKeep

  useEffect(() => {
    let cancelled = false
    void Promise.all(slides.map((_, i) => window.slidesApi.getAnimations(i)))
      .catch(() => [])
      .then((lists) => {
        if (!cancelled) setAllAnims(lists)
      })
    void window.slidesApi
      .getShowTimings()
      .catch(() => [])
      .then((list) => {
        if (!cancelled) setTimings(list)
      })
    void Promise.all(slides.map((_, i) => window.slidesApi.getShapeKeys(i))).then((keys) => {
      if (!cancelled) keysRef.current = keys
    })
    void Promise.all(slides.map((_, i) => window.slidesApi.getNotes(i))).then((notes) => {
      if (!cancelled) setAllNotes(notes)
    })
    return () => {
      cancelled = true
    }
  }, [slides])

  const curIdx = order[pos]!
  const slide = slides[curIdx]
  const { drawn, played, hiddenIds } = useShownSlide(slide, timings?.[curIdx], setup.showNarration)
  const player = useAnimPlayer()
  const ink = useShowInk(
    curIdx,
    slide ? slide.heightPx / slide.widthPx : 9 / 16,
    window.slidesApi.presenterInk,
    setup.penColor,
  )
  const { eraseAll } = ink
  /** The page turn under way: what plays over the page come to, here and in the audience window */
  const { turn, entering, stageRef, leftRef, go, finish } = usePageTurn(curIdx)

  const morph = useMorphPages(turn, slides, timings)

  // The slide the show opens on comes in as any other does, out of black
  const ready = covered && timings != null && allAnims != null
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!ready || open) return
    setOpen(true)
    go({ to: curIdx, from: null, transition: timings?.[curIdx]?.transition })
  }, [ready, open, curIdx, timings, go])

  // Load the page's animations on every turn (forward = initial state, back = finished state);
  // the page of that visit is what the broadcast tells of once the player has it
  const loadedRef = useRef<{ idx: number; fresh: boolean }>({ idx: curIdx, fresh: true })
  useLayoutEffect(() => {
    if (!open) return
    loadedRef.current = { idx: curIdx, fresh: navModeRef.current === 'fresh' }
    player.load(showAnimations(allAnims?.[curIdx] ?? [], setup), navModeRef.current, {
      clickable: true,
      held: entering,
      visit: turn.nonce,
    })
  }, [allAnims, turn.nonce, open, player.load]) // eslint-disable-line react-hooks/exhaustive-deps
  // effects that begin by themselves wait for the transition to end
  useLayoutEffect(() => {
    if (!entering) player.begin()
  }, [entering, player.epoch, player.begin]) // eslint-disable-line react-hooks/exhaustive-deps

  useTransitionSound(open ? curIdx : undefined, timings, navModeRef, turn.nonce, ended)

  // ── Multi-screen: open the audience window on entry, close on exit ─────────────
  useEffect(() => {
    let disposed = false
    const offAudience = window.slidesApi.onPresenterAudienceChanged?.((audience) => {
      if (!disposed) setHasAudience(audience)
    })
    void window.slidesApi.presenterStart().then((r) => {
      if (!disposed) setHasAudience(r.audience)
    })
    return () => {
      disposed = true
      offAudience?.()
      void window.slidesApi.presenterEnd()
    }
  }, [])

  // Broadcast show state, once the player has the page of this visit: its cursor is told with the page
  const lastPlayRef = useRef<PageTurn['play']>(null)
  if (turn.play) lastPlayRef.current = turn.play
  useEffect(() => {
    if (!open || player.visit !== turn.nonce) return
    const state: ShowSyncState = {
      idx: loadedRef.current.idx,
      fresh: loadedRef.current.fresh,
      turn: turnSyncOf(turn, lastPlayRef.current),
      played: player.played,
      playing: player.playing,
      triggers: player.triggerSync,
      ended,
      black: blank === 'black',
      white: blank === 'white',
      laserColor,
    }
    window.slidesApi.presenterSync(state)
  }, [
    open,
    turn,
    player.visit,
    player.epoch,
    player.played,
    player.playing,
    player.triggerSync,
    ended,
    blank,
    laserColor,
  ])

  // the laser belongs to the page it was on
  useEffect(laserOff, [pos, laserOff])

  /** Leaves this view, for the editor or for the full-screen show; `kept` is the ink to be kept */
  const leaveRef = useRef((_kept?: ShowInk) => {})
  leaveRef.current = (kept) => {
    const last = order[Math.min(pos, order.length - 1)] ?? startAt
    if (keepFsRef.current) onUseSlideShow?.(last, kept)
    else onExit(last, kept)
  }
  /** Ends the show; one that was drawn on asks about its ink first */
  const exitRef = useRef(() => {})
  exitRef.current = () => {
    if (askRef.current) return
    if (!hasInk(ink.ink)) {
      leaveRef.current()
      return
    }
    ink.release()
    setTool('arrow')
    setAskKeep(true)
  }

  // System full screen: requested on entry; kept when switching to normal show (SlideShowView takes over seamlessly)
  const keepFsRef = useRef(false)
  useEffect(() => {
    // Same cover mechanics as SlideShowView: one main-side call bleeds the view over
    // the tab strip and snaps the window (macOS simpleFullScreen, no Space animation);
    // HTML fullscreen is only used off-macOS where it is instant.
    let alive = true
    const enter = () => {
      if (!IS_MAC) enterShowFullscreen()
    }
    // the full screen of a show that just ended is on its way out: asked for again once it is gone
    const stale = fullscreenIsLeaving()
    const again = () => {
      if (!document.fullscreenElement && alive) enter()
      document.removeEventListener('fullscreenchange', again)
    }
    if (stale) document.addEventListener('fullscreenchange', again)
    const snapped = window.slidesApi.setShowFullScreen?.(true) ?? Promise.resolve()
    void snapped
      .catch(() => {})
      .then(() => {
        enter()
        // Same settle condition as SlideShowView: viewport spans the whole
        // screen in BOTH dimensions — no bleed-only or full-width-only
        // intermediate passes. Deadline covers stale preloads that never snap.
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
    return () => {
      alive = false
      document.removeEventListener('fullscreenchange', again)
      if (!keepFsRef.current) {
        leaveShowFullscreen()
        void window.slidesApi.setShowFullScreen?.(false)
      }
      liftShowCurtain()
    }
  }, [])

  // Curtain from startPresenterView: needed only until the presenter reveals
  useEffect(() => {
    if (covered) liftShowCurtain()
  }, [covered])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** Play-order positions left behind ("Last Slide Viewed" walks them back) */
  const visitedRef = useRef<number[]>([])
  /** 'on' plays the page from its beginning, with its transition; 'back' steps back out of this one */
  const goTo = useCallback(
    (nextPos: number, how: 'on' | 'back', fromHistory = false, inOrder = order) => {
      const target = inOrder[nextPos]
      if (target == null) return
      if (nextPos !== pos && !fromHistory) visitedRef.current = pushVisited(visitedRef.current, pos)
      navModeRef.current = how === 'on' ? 'fresh' : 'all'
      go({
        to: target,
        from: curIdx,
        transition: timings?.[how === 'on' ? target : curIdx]?.transition,
        back: how === 'back',
      })
      setPos(nextPos)
    },
    [order, pos, curIdx, timings, go],
  )

  /** Out of a custom show a link led to, back to the link's slide */
  const { leave: leaveShow, enter: enterShow, returnSlide } = sequence
  const backFromShow = useCallback((): void => {
    const back = leaveShow()
    if (!back) return
    visitedRef.current = back.visited
    setEnded(false)
    goTo(back.pos, 'back', true, back.order)
  }, [leaveShow, goTo])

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
    else if (returnSlide != null) backFromShow()
    else if (setup.loop) goTo(0, 'on')
    else setEnded(true)
  }, [ended, pos, order.length, goTo, playOn, setup.loop, returnSlide, backFromShow])

  const prev = useCallback(() => {
    if (ended) {
      setEnded(false)
      return
    }
    if (playBack()) return
    if (pos > 0) goTo(pos - 1, 'back')
  }, [ended, pos, goTo, playBack])

  const objects = useShowObjects(slides)
  const [flash, setFlash] = useState<ActionFlashState | null>(null)
  useEffect(() => setFlash(null), [turn.nonce])
  useEffect(() => stopActionSound, [])
  const followLink = (target: ActionTargetOp): void => {
    if (isFileLink(target)) {
      openFileLink(target)
      return
    }
    if (target.kind === 'customshow') {
      const into = enterShow(target, pos, visitedRef.current)
      if (!into) return
      visitedRef.current = []
      goTo(into.pos, 'on', true, into.order)
      return
    }
    const move = linkMove(target, order, pos)
    if (!move) return
    if (move.type === 'goto') goTo(move.pos, 'on')
    else if (move.type === 'end') exitRef.current()
    else if (move.type === 'url') window.open(move.url, '_blank', 'noreferrer')
    else {
      const p = visitedRef.current.pop()
      if (p == null) backFromShow()
      else goTo(p, 'back', true)
    }
  }

  /** A click on the slide, here or in the audience window (0..1 across and down it) */
  const clickSlide = (at: { x: number; y: number } | null) => {
    if (blank !== 'none') {
      setKeys(INITIAL_SHOW_KEYS)
      return
    }
    const on =
      at && slide && !ended && !entering ? objects.clickAt(curIdx, slide, at, player.states) : null
    if (on) {
      if (on.hit) {
        playActionSound(curIdx, on.hit.action)
        if (on.hit.action.highlight) setFlash({ box: on.hit.box, nonce: performance.now() })
      }
      if (on.link) followLink(on.link)
      return
    }
    if (at && slide && !ended && !entering && player.triggerIds.size > 0) {
      const id = hitTrigger(
        slide.nodes,
        at.x * slide.widthPx,
        at.y * slide.heightPx,
        player.triggerIds,
        player.states,
      )
      if (id && player.fire(id)) return
    }
    // "On Mouse Click" off: a click still plays the page's click animations, but does not turn it
    if (showClickAction(timings?.[curIdx]?.advanceOnClick, ended) === 'steps') playOn()
    else next()
  }

  // Set Up Slide Show auto-advance (same rules as SlideShowView); the paused timer holds it too.
  // This view drives the audience window, so the audience follows through the usual sync.
  useAutoAdvance(
    {
      slideMs: slideAutoMs(setup, timings?.[curIdx]?.advanceMs),
      held: !open || entering || paused || askKeep || blank !== 'none',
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

  // Navigation sent back from the audience window (clicks/keys)
  const nextRef = useRef(next)
  nextRef.current = next
  const prevRef = useRef(prev)
  prevRef.current = prev
  const clickRef = useRef(clickSlide)
  clickRef.current = clickSlide
  useEffect(
    () =>
      window.slidesApi.onAudienceNav((action) => {
        if (askRef.current) return
        if (typeof action === 'object') {
          clickRef.current(action.click)
          return
        }
        const r = reduceAudienceNav(showKeysRef.current, action)
        setKeys(r.state)
        if (r.action.type === 'next') nextRef.current()
        else if (r.action.type === 'prev') prevRef.current()
        else if (r.action.type === 'exit') exitRef.current()
      }),
    [setKeys],
  )

  // Keyboard navigation (capture beats the editor's generic shortcuts; keys match SlideShowView)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the question about the ink has the keys while it is up
      if (askRef.current) return
      // the focused splitter resizes the notes column with these keys instead of turning pages
      if (
        SPLITTER_KEYS.has(e.key) &&
        e.target instanceof Element &&
        e.target.closest('.pv-splitter')
      )
        return
      const r = reduceShowKey(showKeysRef.current, e.key, e)
      if (!r) return
      e.preventDefault()
      setKeys(ended ? { ...r.state, screen: 'none' } : r.state)
      switch (r.action.type) {
        case 'exit':
          // a tool in hand is put down first
          if (isToolPointer(toolRef.current)) {
            setTool('arrow')
            return
          }
          // the question this may raise closes on Esc too: this Esc is spent
          e.stopPropagation()
          exitRef.current()
          return
        case 'eraseInk':
          eraseAll()
          return
        case 'pause':
          setPaused((v) => !v)
          return
        case 'pointer':
          setTool(nextPointer(toolRef.current, r.action.mode))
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
  }, [next, prev, goTo, order, ended, setKeys, setTool, eraseAll])

  // Scroll the current thumbnail into view
  const filmRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    filmRef.current
      ?.querySelector('.pv-film-cur')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [pos])

  // ── Ink pointer events (normalized coordinates, each side restores its own) ────────────
  const normPoint = useCallback((e: React.PointerEvent): { x: number; y: number } | null => {
    const r = stageboxRef.current?.getBoundingClientRect()
    if (!r || r.width === 0 || r.height === 0) return null
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    }
  }, [])

  const onStagePointerDown = (e: React.PointerEvent) => {
    const p = isInkPointer(tool) && e.button === 0 ? normPoint(e) : null
    if (!p || !isInkPointer(tool)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    ink.press(tool, p.x, p.y)
  }

  const onStagePointerMove = (e: React.PointerEvent) => {
    const p = isToolPointer(tool) ? normPoint(e) : null
    if (!p) return
    if (isInkPointer(tool)) {
      ink.drag(tool, p.x, p.y)
      return
    }
    setLaser(p)
    const now = performance.now()
    if (now - laserSentAtRef.current > 30) {
      laserSentAtRef.current = now
      window.slidesApi.presenterInk({ type: 'laser', x: p.x, y: p.y })
    }
  }

  const onStagePointerLeave = () => {
    if (tool === 'laser') laserOff()
  }

  if (!slide) return null

  // Left main area auto-fit: subtract the right column/top bar/timer row/toolbar/thumbnail strip, then take the max fit by aspect ratio
  const ar = slide.widthPx / slide.heightPx
  const sideW = clampPresenterSideW(preferredSideW, size.w)
  const nextW = presenterNextThumbW(sideW, size.h - TOP_H - FILM_H, ar)
  const mainW = size.w - sideW
  const mainH = size.h - TOP_H - TIMER_H - BOTTOM_H - FILM_H
  const fitW = Math.max(80, Math.round(Math.min(mainW - 48, (mainH - 16) * ar)))
  const fitH = Math.round(fitW / ar)

  const nextSlide = ended ? null : (slides[order[pos + 1] ?? -1] ?? null)
  const notes = allNotes[order[pos]!] ?? ''

  const useShow = () => {
    keepFsRef.current = true
    exitRef.current()
  }

  /** Where on the slide a click is (0..1 across and down it), or null off it */
  const clickPoint = (e: React.MouseEvent): { x: number; y: number } | null => {
    const box = stageboxRef.current?.getBoundingClientRect()
    return box ? slideClickPoint(box, e.clientX, e.clientY) : null
  }

  const bodyIsRtl = () => {
    const body = bodyRef.current
    return body ? getComputedStyle(body).direction === 'rtl' : false
  }

  /** Dragging the splitter: the column follows the pointer, the width is remembered on release */
  const onSplitterPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current
    if (!body || e.button !== 0) return
    e.preventDefault()
    const rect = body.getBoundingClientRect()
    const rtl = bodyIsRtl()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    endSideDragRef.current?.()
    // a press without a move saves nothing, so a width this window clamps stays remembered
    const end = startSideDrag({
      widthAt: (clientX) =>
        clampPresenterSideW(presenterSideWAtPointer(clientX, rect, rtl), window.innerWidth),
      preview: setPreferredSideW,
      commit: (w) => {
        endSideDragRef.current = null
        rememberSideW(w)
      },
    })
    endSideDragRef.current = end
  }

  const onSplitterKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const w = presenterSideWForKey(sideW, e.key, {
      shift: e.shiftKey,
      rtl: bodyIsRtl(),
      windowW: size.w,
    })
    if (w === null) return
    e.preventDefault()
    rememberSideW(w)
  }

  return (
    <div className={`presenter${covered ? '' : ' pv-uncovered'}`}>
      <div className="pv-top">
        <button
          className="pv-top-btn pv-top-exit"
          onClick={() => exitRef.current()}
          data-tip={t('panePresenterEndTip')}
        >
          ⊗ {t('panePresenterEndShow')}
        </button>
        <button
          className="pv-top-btn"
          disabled={!hasAudience}
          onClick={() => void window.slidesApi.presenterSwap()}
          data-tip={hasAudience ? t('panePresenterSwapTip') : t('panePresenterNoSecond')}
        >
          ⇄ {t('panePresenterSwap')}
        </button>
        {onUseSlideShow && (
          <button className="pv-top-btn" onClick={useShow} data-tip={t('panePresenterUseShowTip')}>
            ▤ {t('panePresenterUseShow')}
          </button>
        )}
        <div className="pv-top-spacer" />
        {!hasAudience && <span className="pv-top-hint">{t('panePresenterSingleHint')}</span>}
      </div>
      <div className="pv-body" ref={bodyRef}>
        <div className="pv-left">
          <div className="pv-timer-row">
            <span className="pv-timer" data-tip={t('panePresenterElapsed')}>
              {fmtElapsed(elapsed)}
            </span>
            <button
              className="pv-mini-btn"
              onClick={() => setPaused((v) => !v)}
              data-tip={paused ? t('panePresenterResume') : t('panePresenterPause')}
              aria-label={paused ? t('panePresenterResume') : t('panePresenterPause')}
            >
              {paused ? '▶' : '❚❚'}
            </button>
            <button
              className="pv-mini-btn"
              onClick={() => {
                setElapsed(0)
                setPaused(false)
              }}
              data-tip={t('panePresenterRestart')}
              aria-label={t('panePresenterRestart')}
            >
              ↻
            </button>
            <div className="pv-top-spacer" />
            <span className="pv-clock" data-tip={t('panePresenterClock')}>
              {clock}
            </span>
          </div>
          <div
            className="pv-stage"
            onClick={isToolPointer(tool) ? undefined : (e) => clickSlide(clickPoint(e))}
          >
            {ended ? (
              <div className="pv-end">{t('panePresenterEnded')}</div>
            ) : (
              <div
                ref={stageboxRef}
                className={`pv-stagebox${isToolPointer(tool) ? ` pv-tool-${tool}` : ''}`}
                style={{ width: fitW, height: fitH }}
                onPointerDown={onStagePointerDown}
                onPointerMove={onStagePointerMove}
                onPointerUp={ink.release}
                onPointerCancel={ink.release}
                onPointerLeave={onStagePointerLeave}
              >
                {!open ? null : morph ? (
                  <MorphStage
                    key={`morph-${turn.nonce}`}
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
                ) : (
                  <React.Fragment key={turn.nonce}>
                    <AnimatedSlideStage
                      slide={drawn}
                      images={images}
                      width={fitW}
                      states={player.states}
                      stageRef={(st) => (stageRef.current = st)}
                    />
                    <ShowMediaLayer
                      key={curIdx}
                      slide={played}
                      hiddenIds={hiddenIds}
                      slideIndex={curIdx}
                      width={fitW}
                      commands={player.mediaCmds}
                      triggerSounds={player.triggerSounds}
                      epoch={player.epoch}
                      mediaBase={player.mediaBase}
                      muted
                      interactive={false}
                    />
                    {turn.play && (
                      <TransitionCanvas
                        play={turn.play}
                        back={turn.back}
                        prev={leftRef.current}
                        nextFrame={() =>
                          snapshotStage(stageRef.current, needsParts(turn.play?.kind))
                        }
                        width={fitW}
                        height={fitH}
                        onDone={() => finish()}
                      />
                    )}
                  </React.Fragment>
                )}
                <ActionFlash
                  flash={flash}
                  slideWidth={slide.widthPx}
                  slideHeight={slide.heightPx}
                  onDone={() => setFlash(null)}
                />
                <InkLayer
                  strokes={ink.strokes}
                  laser={laser}
                  laserColor={laserColor}
                  width={fitW}
                  height={fitH}
                />
                {blank !== 'none' && (
                  <div
                    className={blank === 'black' ? 'pv-black' : 'pv-white'}
                    data-tip={t(
                      blank === 'black' ? 'panePresenterBlackOn' : 'panePresenterWhiteOn',
                    )}
                  />
                )}
              </div>
            )}
          </div>
          <div className="pv-bottomrow">
            <div className="pv-tools">
              {TOOLS.map(([which, Icon, label]) => (
                <button
                  key={which}
                  className={`pv-tool-btn${tool === which ? ' pv-tool-on' : ''}`}
                  aria-pressed={tool === which}
                  onClick={() => setTool(tool === which ? 'arrow' : which)}
                  data-tip={t(label)}
                  aria-label={t(label)}
                >
                  <Icon size={17} />
                </button>
              ))}
              <button
                className="pv-tool-btn"
                disabled={ink.strokes.length === 0}
                onClick={eraseAll}
                data-tip={t('panePresenterEraseInk')}
                aria-label={t('panePresenterEraseInk')}
              >
                ⌫
              </button>
              <button
                className={`pv-tool-btn${blank === 'black' ? ' pv-tool-on' : ''}`}
                onClick={() => setKeys(toggleScreen(showKeysRef.current, 'black'))}
                data-tip={t('panePresenterBlackTip')}
                aria-label={t('panePresenterBlackTip')}
              >
                ▮
              </button>
            </div>
            <div className="pv-nav">
              <button
                className="pv-round"
                disabled={!ended && pos === 0 && player.played === 0 && !player.playing}
                onClick={prev}
                data-tip={t('panePresenterPrevTip')}
                aria-label={t('panePresenterPrevTip')}
              >
                ‹
              </button>
              <div className="pv-nav-mid">
                <div className="pv-nav-label">
                  {t('panePresenterSlideOf', { cur: pos + 1, total: order.length })}
                </div>
                <div className="pv-progress">
                  <div style={{ width: `${Math.round(((pos + 1) / order.length) * 100)}%` }} />
                </div>
              </div>
              <button
                className="pv-round"
                onClick={next}
                data-tip={t('panePresenterNextTip')}
                aria-label={t('panePresenterNextTip')}
              >
                ›
              </button>
            </div>
            <div className="pv-tools" style={{ visibility: 'hidden' }} aria-hidden />
          </div>
        </div>
        <div
          className="pv-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('panePresenterResizeNotes')}
          aria-valuenow={sideW}
          aria-valuemin={PRESENTER_SIDE_W_MIN}
          aria-valuemax={presenterSideMaxW(size.w)}
          tabIndex={0}
          data-tip={t('panePresenterResizeNotes')}
          onPointerDown={onSplitterPointerDown}
          // a mouse drag must not leave the focus here, or the arrow keys would resize instead of turning pages
          onMouseDown={(e) => e.preventDefault()}
          onKeyDown={onSplitterKeyDown}
          onDoubleClick={() => rememberSideW(PRESENTER_SIDE_W_DEFAULT)}
        />
        <div className="pv-side" style={{ width: sideW }}>
          <div className="pv-section-label">{t('panePresenterNextSlide')}</div>
          <div className="pv-next">
            {nextSlide ? (
              <SlideThumb slide={nextSlide} images={images} width={nextW} />
            ) : (
              <div className="pv-next-none">{ended ? '—' : t('panePresenterLastSlide')}</div>
            )}
          </div>
          <div className="pv-section-label">{t('panePresenterNotes')}</div>
          <div className="pv-notes" style={{ fontSize: noteSize }}>
            {notes.trim() ? notes : t('panePresenterNoNotes')}
          </div>
          <div className="pv-notes-size">
            <button
              className="pv-mini-btn"
              onClick={() => setNoteSize((s) => Math.min(28, s + 2))}
              data-tip={t('panePresenterNotesBigger')}
            >
              A⁺
            </button>
            <button
              className="pv-mini-btn"
              onClick={() => setNoteSize((s) => Math.max(11, s - 2))}
              data-tip={t('panePresenterNotesSmaller')}
            >
              A⁻
            </button>
          </div>
        </div>
      </div>
      <div className="pv-film" ref={filmRef}>
        {order.map((idx, i) => (
          <div
            key={i}
            className={`pv-film-item${i === pos ? ' pv-film-cur' : ''}`}
            onClick={() => {
              setEnded(false)
              goTo(i, 'on')
            }}
            data-tip={t('panePresenterFilmSlideN', { n: i + 1 })}
          >
            <SlideThumb slide={slides[idx]!} images={images} width={150} />
          </div>
        ))}
      </div>
      {askKeep && (
        <KeepInkDialog
          onDiscard={() => leaveRef.current()}
          onKeep={() => leaveRef.current(ink.ink)}
        />
      )}
    </div>
  )
}
