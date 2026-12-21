/**
 * Captions from speech, on the shell's side: asks the person before the model
 * is fetched the first time, hears a recording in a process of its own, and
 * tells the tab how far it is. No sound leaves this computer; the only thing
 * that goes out is the request for the model's file.
 */
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app, dialog, net, utilityProcess } from 'electron'
import type { BrowserWindow } from 'electron'
import type { VideoSpeechState } from '../shared/ipc'
import { tv } from './i18n-main'
import { fetchModel, hasModel, modelSize, removeModel, SPEECH_MODEL } from './speech-model'

/** what is heard: the text, and each word with its seconds */
export interface HeardSpeech {
  text: string
  words: { token: string; start: number; end: number }[]
}

/** The tab whose video is heard, as far as this needs it. */
export interface SpeechTab {
  /** shows how far it is, over the timeline's corner */
  show(state: VideoSpeechState): void
}

interface Run {
  tab: SpeechTab
  stopped: AbortController
}
const runs = new Map<number, Run>()
/** the question on a tab, answered by the person or by the stop of its run */
const questions = new Map<SpeechTab, (yes: boolean) => void>()
/** A request may hold many recordings: after a no, a stop or a failure the rest are not asked about again. */
const refusedAt = new Map<SpeechTab, { at: number; why: string }>()
const SAME_REQUEST_MS = 3000
/**
 * What the sentence of the person's no to the model starts with, so the video
 * server tells it from a failure (host/speech.mjs DECLINED, which takes it off
 * before the sentence is shown): music then does not ask again in that project.
 */
const DECLINED = '[declined] '

// a development run only, as the editing kit (video-main.ts)
const engineDir = (): string => join(app.getAppPath(), '..', 'video', 'out', 'speech')
const modelPath = (): string => join(app.getPath('userData'), 'video', 'speech', SPEECH_MODEL.file)

/** Whether this build can hear speech: the engine is there for this platform. */
export const canHearSpeech = (): boolean => existsSync(join(engineDir(), '.stamp'))

function refuse(tab: SpeechTab, why: string): never {
  refusedAt.set(tab, { at: Date.now(), why })
  throw new Error(why)
}

let fetching: Promise<void> | null = null

/** Whether the model is on this computer (music then hears new footage without asking). */
export const speechModelHere = (): Promise<boolean> => hasModel(modelPath())

/** Deletes the model when the person says so, and ends what is using it. */
export async function askToRemoveModel(window: BrowserWindow): Promise<void> {
  const size = await modelSize(modelPath())
  if (!size) {
    await dialog.showMessageBox(window, { type: 'info', message: tv('speechNone') })
    return
  }
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: tv('speechRemoveAsk', { size }),
    buttons: [tv('speechRemoveYes'), tv('btnCancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })
  if (response !== 0) return
  for (const { stopped } of runs.values()) stopped.abort()
  await fetching?.catch(() => {})
  await removeModel(modelPath())
}

/** The model is there, or the person is asked and it is fetched; throws a sentence for the person. */
export async function readySpeech(run: number, tab: SpeechTab): Promise<void> {
  const before = refusedAt.get(tab)
  if (before && Date.now() - before.at < SAME_REQUEST_MS) refuse(tab, before.why)
  const stopped = new AbortController()
  runs.set(run, { tab, stopped })
  if (await hasModel(modelPath())) return
  const yes = await new Promise<boolean>((answer) => {
    questions.get(tab)?.(false)
    questions.set(tab, answer)
    stopped.signal.addEventListener('abort', () => answer(false), { once: true })
    tab.show({ kind: 'ask', megabytes: Math.round(SPEECH_MODEL.bytes / 1e6) })
  })
  questions.delete(tab)
  if (!yes) {
    tab.show({ kind: 'idle' })
    // called off (the panel closed, the music went) is no answer
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    refuse(tab, DECLINED + tv('speechNoModel'))
  }
  try {
    tab.show({ kind: 'getting', done: 0 })
    // two tabs asking at once wait for the one file
    fetching ??= fetchModel(modelPath(), {
      fetch: (url, init) => net.fetch(url, init),
      signal: stopped.signal,
      onProgress: (done) => tab.show({ kind: 'getting', done }),
    }).finally(() => {
      fetching = null
    })
    await fetching
  } catch (error) {
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    console.warn('[video] the speech model:', error)
    refuse(tab, tv('speechGetFailed'))
  } finally {
    tab.show({ kind: 'idle' })
  }
}

/** Hears a recording's samples (16 kHz mono floats in a file). */
export async function hearSpeech(run: number, samples: string): Promise<HeardSpeech> {
  const started = runs.get(run)
  if (!started) throw new Error(tv('speechStopped'))
  const { tab, stopped } = started
  if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
  tab.show({ kind: 'hearing', done: 0 })
  const child = utilityProcess.fork(
    join(app.getAppPath(), '..', 'video', 'host', 'speech-run.mjs'),
    [join(engineDir(), 'node_modules'), modelPath(), resolve(samples)],
    { serviceName: 'ieum-speech', stdio: 'pipe' },
  )
  let said = ''
  child.stderr?.on('data', (chunk) => {
    said = (said + String(chunk)).slice(-2000)
  })
  child.stdout?.resume()
  try {
    return await new Promise<HeardSpeech>((done, fail) => {
      stopped.signal.addEventListener('abort', () => fail(new Error('stopped')), { once: true })
      if (stopped.signal.aborted) fail(new Error('stopped'))
      child.on('message', (message: { done?: number; result?: HeardSpeech; error?: string }) => {
        if (message.done !== undefined) tab.show({ kind: 'hearing', done: message.done })
        else if (message.result) done(message.result)
        else fail(new Error(message.error ?? 'no answer'))
      })
      child.on('exit', (code) => fail(new Error(`the engine ended (${code}) ${said}`)))
    })
  } catch (error) {
    if (stopped.signal.aborted) refuse(tab, tv('speechStopped'))
    console.warn('[video] speech:', error)
    throw new Error(tv('speechFailed'), { cause: error })
  } finally {
    child.kill()
    tab.show({ kind: 'idle' })
  }
}

/** The request of a run is over, or was called off (the panel closed, the AI stopped). */
export function stopSpeech(run: number): void {
  runs.get(run)?.stopped.abort()
  runs.delete(run)
}

/** The person's answer to the question on a tab. */
export function answerSpeech(tab: SpeechTab, yes: boolean): void {
  questions.get(tab)?.(yes)
}

/** The person's Cancel, or the tab is gone. */
export function stopSpeechOf(tab: SpeechTab): void {
  for (const one of runs.values()) if (one.tab === tab) one.stopped.abort()
}
