import type { BrowserWindow, MessageBoxOptions } from 'electron'
import type { Lang } from '@genoffice/i18n'
import { cancelUpdateRestart } from '../../update-restart'
import { workShellText } from './shell-text'

/**
 * Documents are written only while the person can see how far they are. Closing the last
 * window or ending the app asks once, before anything else is asked, and the work stops when
 * the last window is really gone: whatever calls the closing off in between leaves it running.
 */

export interface WorkClosingDeps {
  /** How many documents are written or wait */
  remaining(): number
  stopForClosing(): Promise<void>
  /** The shell window and the documents' own windows; closed and missing ones are left out here */
  windows(): readonly (BrowserWindow | null)[]
  /** The system's message box; the index of the button */
  ask(parent: BrowserWindow | undefined, options: MessageBoxOptions): Promise<number>
  lang(): Lang
  /** Shows the shell window, and makes one when there is none */
  reveal(): void
  quit(): void
  /** A quit has been held or called off: takes back what was told about it already */
  quitIsOff(): void
}

const STOP_AND_CLOSE = 0
const KEEP_WRITING = 1

let deps: WorkClosingDeps | null = null
/** The person said [Stop and close], and that closing is under way */
let isAgreed = false
let asking: Promise<boolean> | null = null
/** A file that was being written when the work stopped still counts until it is there */
let isStopping = false
let isSystemEnding = false

/** Once, when the work can begin. Until then nothing here holds anything. */
export function installWorkClosing(given: WorkClosingDeps): void {
  deps = given
  isAgreed = false
  asking = null
  isStopping = false
  isSystemEnding = false
}

/** Windows a person can get to: a recording may have hidden one that goes on */
const reachable = (): BrowserWindow[] =>
  (deps?.windows() ?? []).filter(
    (window): window is BrowserWindow =>
      !!window && !window.isDestroyed() && (window.isVisible() || window.isMinimized()),
  )

const isAnswerNeeded = (): boolean =>
  deps !== null && !isSystemEnding && !isAgreed && !isStopping && deps.remaining() > 0

function ask(parent: BrowserWindow | undefined): Promise<boolean> {
  asking ??= askNow(parent).finally(() => (asking = null))
  return asking
}

async function askNow(parent: BrowserWindow | undefined): Promise<boolean> {
  const { lang, remaining } = deps!
  const say = (key: Parameters<typeof workShellText>[1]) =>
    workShellText(lang(), key, { count: remaining() })
  const answer = await deps!.ask(parent, {
    type: 'question',
    message: say('closingMessage'),
    detail: say('closingDetail'),
    buttons: [say('stopAndClose'), say('keepWriting')],
    defaultId: KEEP_WRITING,
    cancelId: KEEP_WRITING,
    noLink: true,
  })
  isAgreed = answer === STOP_AND_CLOSE
  return isAgreed
}

/** Closing this window has to wait for an answer: it is the last one */
export function workNeedsAnswer(window: BrowserWindow): boolean {
  return isAnswerNeeded() && reachable().every((other) => other === window)
}

/**
 * True: as far as the work goes, the window may close. To be called again after other
 * questions, during which this window can have become the last one.
 */
export async function mayCloseDespiteWork(window: BrowserWindow): Promise<boolean> {
  return !workNeedsAnswer(window) || ask(window)
}

/** Something else called the closing off: the work goes on, and the next closing asks again */
export function workClosingCalledOff(): void {
  isAgreed = false
}

/** The windows were sent away instead of closed */
export function workWindowsAway(): void {
  if (isAgreed) stop()
}

/** The shell window or a document's own window is gone */
export function workWindowClosed(): void {
  if (reachable().length === 0) stop()
}

/** Questions that wait for an answer end their programs too, so this does not look at the count */
function stop(): void {
  if (!deps) return
  isAgreed = false
  isStopping = true
  deps
    .stopForClosing()
    .catch((error: unknown) => console.error('[work] could not stop for closing:', error))
    .finally(() => (isStopping = false))
}

/**
 * The app is asked to end. True: not yet. It is ended again after [Stop and close], before
 * any window has closed or asked for itself.
 */
export function workHoldsQuit(): boolean {
  if (!deps || isSystemEnding || (!asking && !isAnswerNeeded())) return false
  deps.quitIsOff()
  if (!asking) void askToQuit()
  return true
}

async function askToQuit(): Promise<void> {
  const { quit, quitIsOff, reveal } = deps!
  const windows = reachable()
  let mayQuit = false
  try {
    mayQuit = await ask(windows.find((window) => window.isFocused()) ?? windows[0])
  } catch (error) {
    console.error('[work] the question before closing failed:', error)
  }
  if (mayQuit) return quit()
  quitIsOff()
  cancelUpdateRestart()
  if (reachable().length === 0) reveal()
}

/** The computer shuts down, or the person signs out: nothing is asked from here on */
export function workSystemIsEnding(): void {
  isSystemEnding = true
}
