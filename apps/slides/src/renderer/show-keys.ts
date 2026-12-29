/**
 * Pure key handling for slide shows (PowerPoint keyset): navigation keys, B / . and W / ,
 * blackout toggles, digits + Enter go-to, the pointer's keys, H for a hidden slide, E for the ink.
 * No React/DOM dependency so the mapping is unit-testable.
 */

export type ShowScreen = 'none' | 'black' | 'white'

/** 'arrow' goes away once the mouse has rested; 'visible' stays, 'hidden' never shows */
export type ShowPointer =
  'arrow' | 'visible' | 'hidden' | 'pen' | 'laser' | 'highlighter' | 'eraser'

/** How long the mouse rests before the arrow goes; any move brings it back */
export const POINTER_IDLE_MS = 3000

/** the pointers that draw on or wipe the slide instead of clicking it */
export const isInkPointer = (p: ShowPointer): p is 'pen' | 'highlighter' | 'eraser' =>
  p === 'pen' || p === 'highlighter' || p === 'eraser'

/** a pointer that is a tool in hand, which Esc puts down before it ends the show */
export const isToolPointer = (p: ShowPointer): boolean => isInkPointer(p) || p === 'laser'

export interface ShowKeyMods {
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
}

export interface ShowKeyState {
  screen: ShowScreen
  /** Digits typed so far for "number + Enter" go-to */
  digits: string
}

export const INITIAL_SHOW_KEYS: ShowKeyState = { screen: 'none', digits: '' }

export type ShowKeyAction =
  | { type: 'exit' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'first' }
  | { type: 'last' }
  /** 1-based slide number as printed in the deck */
  | { type: 'goto'; slideNumber: number }
  /** H: the slide after this one, when it is hidden */
  | { type: 'nextHidden' }
  /** E: the ink of the slide goes */
  | { type: 'eraseInk' }
  /** Ctrl+M: the ink is put out of sight, and back */
  | { type: 'toggleInk' }
  /** G: every slide of the show */
  | { type: 'seeAll' }
  /** S: a show that moves by itself stands still, and goes on */
  | { type: 'pause' }
  | { type: 'pointer'; mode: ShowPointer | 'toggle' }
  /** Key consumed without navigating (digit buffered, buffer cleared, screen toggled or restored) */
  | { type: 'none' }

const NONE: ShowKeyAction = { type: 'none' }

const NAV_KEYS: Record<string, 'next' | 'prev' | 'first' | 'last'> = {
  ArrowRight: 'next',
  ArrowDown: 'next',
  ' ': 'next',
  Enter: 'next',
  PageDown: 'next',
  n: 'next',
  ArrowLeft: 'prev',
  ArrowUp: 'prev',
  PageUp: 'prev',
  p: 'prev',
  Backspace: 'prev',
  Home: 'first',
  End: 'last',
}

const SCREEN_KEYS: Record<string, ShowScreen> = {
  b: 'black',
  '.': 'black',
  w: 'white',
  ',': 'white',
}

const OTHER_KEYS: Record<string, ShowKeyAction> = {
  h: { type: 'nextHidden' },
  e: { type: 'eraseInk' },
  g: { type: 'seeAll' },
  '-': { type: 'seeAll' },
  s: { type: 'pause' },
  a: { type: 'pointer', mode: 'toggle' },
  '=': { type: 'pointer', mode: 'toggle' },
}

/** Ctrl chords (Command on a Mac) */
const CHORDS: Record<string, ShowKeyAction> = {
  p: { type: 'pointer', mode: 'pen' },
  l: { type: 'pointer', mode: 'laser' },
  i: { type: 'pointer', mode: 'highlighter' },
  e: { type: 'pointer', mode: 'eraser' },
  a: { type: 'pointer', mode: 'arrow' },
  u: { type: 'pointer', mode: 'arrow' },
  h: { type: 'pointer', mode: 'hidden' },
  m: { type: 'toggleInk' },
  s: { type: 'seeAll' },
}

/** Maps a keydown to the next state + action; null = not a show key (leave the event alone) */
export function reduceShowKey(
  state: ShowKeyState,
  rawKey: string,
  mods: ShowKeyMods = {},
): { state: ShowKeyState; action: ShowKeyAction } | null {
  const key = rawKey.length === 1 ? rawKey.toLowerCase() : rawKey
  if (mods.altKey) return null
  if (mods.metaKey || mods.ctrlKey) {
    const action = CHORDS[key]
    return action ? { state, action } : null
  }
  if (key === 'Escape') {
    if (state.digits) return { state: { ...state, digits: '' }, action: NONE }
    return { state, action: { type: 'exit' } }
  }
  // Blacked out: any key restores the slide and is otherwise swallowed
  if (state.screen !== 'none') return { state: { screen: 'none', digits: '' }, action: NONE }
  if (/^[0-9]$/.test(key)) {
    return { state: { ...state, digits: (state.digits + key).slice(-4) }, action: NONE }
  }
  const screen = SCREEN_KEYS[key]
  if (screen) return { state: { screen, digits: '' }, action: NONE }
  if (key === 'Enter' && state.digits) {
    return {
      state: { ...state, digits: '' },
      action: { type: 'goto', slideNumber: parseInt(state.digits, 10) },
    }
  }
  const other = OTHER_KEYS[key]
  if (other) return { state: { ...state, digits: '' }, action: other }
  const nav = NAV_KEYS[key]
  if (!nav) return null
  return { state: { ...state, digits: '' }, action: { type: nav } }
}

/** Toggle a blackout screen (menu / toolbar path): same screen again restores the slide */
export function toggleScreen(
  state: ShowKeyState,
  screen: Exclude<ShowScreen, 'none'>,
): ShowKeyState {
  return { screen: state.screen === screen ? 'none' : screen, digits: '' }
}

/**
 * Play-order position for a typed slide number (1-based, numbered as in the deck). Like
 * PowerPoint, a hidden slide's number lands on the next slide the show does play, and a number
 * past the end lands on the show's last slide.
 */
export function gotoPosition(slideNumber: number, order: readonly number[]): number | null {
  if (!Number.isFinite(slideNumber) || slideNumber < 1 || order.length === 0) return null
  const target = slideNumber - 1
  let best = -1
  for (let p = 0; p < order.length; p++) {
    const idx = order[p]!
    if (idx >= target && (best < 0 || idx < order[best]!)) best = p
  }
  return best >= 0 ? best : order.length - 1
}

/** Audience-window input (click / nav key relayed to the presenter): a blackout restores first */
export function reduceAudienceNav(
  state: ShowKeyState,
  action: 'next' | 'prev' | 'exit',
): { state: ShowKeyState; action: ShowKeyAction } {
  if (action === 'exit') return { state, action: { type: 'exit' } }
  if (state.screen !== 'none') return { state: INITIAL_SHOW_KEYS, action: NONE }
  return { state: { ...state, digits: '' }, action: { type: action } }
}

/** A or = puts the arrow away and brings it back; Ctrl+L puts down the laser it picked up */
export function nextPointer(current: ShowPointer, mode: ShowPointer | 'toggle'): ShowPointer {
  if (mode === 'toggle') return current === 'hidden' ? 'arrow' : 'hidden'
  return mode === 'laser' && current === 'laser' ? 'arrow' : mode
}

/** Stack of play-order positions left behind by navigation ("Last Viewed" walks it back) */
export function pushVisited(stack: readonly number[], pos: number): number[] {
  if (stack[stack.length - 1] === pos) return [...stack]
  return [...stack.slice(-99), pos]
}

/**
 * Where a click in the audience window lands on the slide, 0..1 of its box;
 * null beside the slide, where a click only moves the show on.
 */
export function slideClickPoint(
  box: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0) return null
  const x = (clientX - box.left) / box.width
  const y = (clientY - box.top) / box.height
  return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x, y }
}
