/**
 * A page turn of a running show: the transition into the page come to, up over it until it is
 * through. The show, the audience window and Presenter View share it, so that the three play
 * alike.
 *
 * As PowerPoint has it: the slide a show opens on has its transition too, out of black; a step
 * back out of a slide runs that slide's transition from its end to its start; and a press while
 * one plays ends it and does nothing else.
 */
import { useCallback, useRef, useState, type RefObject } from 'react'
import type Konva from 'konva'
import type { ShowTurnSync, TransitionInfo } from '../shared/ipc'
import { transitionPlay, type TransitionPlay } from './transition-options'
import { needsParts, snapshotStage, type StageShot } from './components/TransitionCanvas'

export interface PageTurn {
  /** One number per page turn, 0 before the first */
  nonce: number
  /** Index of the slide left; null at the start of the show */
  from: number | null
  to: number
  /** What plays over the page; null for one that just shows, and once it is over */
  play: TransitionPlay | null
  back: boolean
  /** A press ended it before its time */
  cut: boolean
}

export interface TurnTo {
  to: number
  /** null for the slide a show opens on */
  from: number | null
  /** The transition to play, as the slide it belongs to is set; none shows the page at once */
  transition?: Pick<TransitionInfo, 'kind' | 'variant' | 'durationMs'> | null
  /** A step back out of `from`: the transition is that slide's, run from its end */
  back?: boolean
}

// full-viewport motion is the highest vestibular risk: with reduced motion the page just shows
const stillWanted = (): boolean =>
  !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** What plays on a page turn; `pick` (0..1) chooses for a "random" slide. */
export function turnPlay({ to, from, transition }: TurnTo, pick: number): TransitionPlay | null {
  const play = transitionPlay(transition ?? undefined, pick)
  // with no other page to morph from the page fades in
  if (play?.kind === 'morph' && (from == null || from === to)) {
    return { ...play, kind: 'fade', variant: null }
  }
  return play
}

export interface PageTurner {
  turn: PageTurn
  /** The transition into the page is still playing */
  entering: boolean
  /** The stage the page is drawn on; a turn takes the picture of the page it leaves from it */
  stageRef: RefObject<Konva.Stage | null>
  /** The page left as it looked when the page was turned; null out of black */
  leftRef: RefObject<StageShot | null>
  go: (to: TurnTo) => void
  /** Plays the turn another window is on (`left` is the page this window showed before it) */
  follow: (to: number, turn: ShowTurnSync, left: StageShot | null) => void
  /** The transition is over: it ran out, or a press cut it short */
  finish: (cut?: boolean) => void
}

export function usePageTurn(at: number): PageTurner {
  const stageRef = useRef<Konva.Stage | null>(null)
  const leftRef = useRef<StageShot | null>(null)
  const [turn, setTurn] = useState<PageTurn>({
    nonce: 0,
    from: null,
    to: at,
    play: null,
    back: false,
    cut: false,
  })
  const go = useCallback((next: TurnTo) => {
    const play = stillWanted() ? null : turnPlay(next, Math.random())
    leftRef.current =
      play && play.kind !== 'morph' && next.from != null
        ? snapshotStage(stageRef.current, needsParts(play.kind))
        : null
    setTurn((t) => ({
      nonce: t.nonce + 1,
      from: next.from,
      to: next.to,
      play,
      back: !!next.back,
      cut: false,
    }))
  }, [])
  const follow = useCallback((to: number, sync: ShowTurnSync, left: StageShot | null) => {
    leftRef.current = left
    const { nonce, from, play, back } = sync
    setTurn({ nonce, from, to, play: sync.cut ? null : play, back: !!back, cut: !!sync.cut })
  }, [])
  const finish = useCallback((cut = false) => {
    setTurn((t) => (t.play ? { ...t, play: null, cut } : t))
  }, [])
  return { turn, entering: turn.play != null, stageRef, leftRef, go, follow, finish }
}

/** The turn as the presenter tells it to the audience window. */
export function turnSyncOf(turn: PageTurn, last: PageTurn['play']): ShowTurnSync | undefined {
  const play = turn.play ?? (turn.cut ? last : null)
  if (!play) return undefined
  return {
    nonce: turn.nonce,
    from: turn.from,
    play,
    ...(turn.back ? { back: true } : {}),
    ...(turn.cut ? { cut: true } : {}),
  }
}
