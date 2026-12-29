import type { WorkDocument, WorkSnapshot } from '@genoffice/project-store/work-api'
import type { Lang } from '@genoffice/i18n'
import { blockedText, isBlocked } from './stop-text'
import type { WorkText } from './work-text'

type Stopped = Extract<WorkDocument['state'], { kind: 'stopped' }>

export interface WorkSummary {
  sentences: string[]
  /** `running`: something is or will be written; `stopped`: nothing goes on without the person */
  state: 'running' | 'stopped' | 'asking'
  /** the connection is why, so another AI is a way on */
  blocked: boolean
}

/** How far the work is that is not over. Only counts, so it does not change with every step */
export function summaryOf(
  { documents, progress, settings }: WorkSnapshot,
  aiOn: boolean,
  lang: Lang,
  tx: WorkText,
): WorkSummary | null {
  if (!progress) return null
  const open = documents.slice(0, progress.total)
  const byId = new Map(open.map((each) => [each.id, each]))
  /** whether it, or one it waits for, is in this state */
  const comesTo = (each: WorkDocument, kind: Stopped['kind'] | 'asking'): boolean =>
    each.state.kind === kind ||
    (each.state.kind === 'waiting' &&
      each.after.some((id) => {
        const needed = byId.get(id)
        return !!needed && comesTo(needed, kind)
      }))
  const waiting = open.filter(({ state }) => state.kind === 'waiting')
  const heldUp = waiting.filter((each) => comesTo(each, 'stopped')).length
  const going =
    progress.writing +
    waiting.filter((each) => !comesTo(each, 'stopped') && !comesTo(each, 'asking')).length

  const sentences: string[] = []
  const say = (count: number, ...said: Parameters<WorkText>): void => {
    if (count > 0) sentences.push(tx(said[0], { count, ...said[1] }))
  }
  const { done, total, stopped, asking } = progress
  if (!aiOn) {
    sentences.push(tx('aiIsOff'))
    say(stopped, 'allStopped')
    return { sentences, state: 'stopped', blocked: false }
  }
  if (going === 0 && stopped > 0) {
    const cause = open.flatMap(({ state }) =>
      state.kind === 'stopped' && isBlocked(state.stop) ? [state.stop] : [],
    )[0]
    if (cause) sentences.push(blockedText(lang, tx, cause))
    say(stopped, 'allStopped')
    say(asking, 'waitForAnswer')
    say(heldUp, 'waitForStopped')
    if (cause) say(done, 'madeStay')
    return { sentences, state: 'stopped', blocked: !!cause }
  }
  if (done > 0) sentences.push(tx('progress', { done, total }))
  else say(total, 'handedOver')
  if (going === 1) sentences.push(tx('runsOne'))
  else if (going > 1) {
    // the connection may allow no more than one, whatever was picked
    const oneByOne =
      settings.mode === 'turn' ||
      waiting.some(
        ({ state }) =>
          state.kind === 'waiting' &&
          (state.for?.how === 'turn' || state.for?.how === 'connection'),
      )
    sentences.push(tx(oneByOne ? 'runsTurn' : 'runsTogether'))
  }
  say(asking, 'waitForAnswer')
  say(stopped, 'someStopped')
  say(heldUp, 'waitForStopped')
  return { sentences, state: going > 0 ? 'running' : 'asking', blocked: false }
}
