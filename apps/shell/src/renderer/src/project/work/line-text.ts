import type { Lang } from '@genoffice/i18n'
import type { WaitsForDocument, WorkNote } from '@genoffice/project-store/work-api'
import type { AppLine } from '../../kb-ask-project'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import { nameOf } from '../document-path'
import { blockedText, isBlocked, stopText } from './stop-text'
import {
  editText,
  panelText,
  sentencesText,
  workText,
  type PanelText,
  type WorkText,
} from './work-text'

const WAITS: Record<WaitsForDocument, ProjectTabKeys['workEdit']> = {
  unsaved: 'lineUnsaved',
  held: 'lineHeld',
  detached: 'lineDetached',
  'ai-busy': 'lineAiBusy',
  recovery: 'lineRecovery',
  'same-document': 'lineSameDocument',
}

function changedLine(lang: Lang, { path, made, left }: WorkNote & { note: 'changed' }): string {
  const name = nameOf(path)
  if (made === 0) {
    return editText(lang, left > 0 ? 'lineLeft' : 'lineNothing', { name, count: left })
  }
  const changed = editText(lang, 'lineChanged', { name, count: made })
  return left > 0
    ? sentencesText(lang, [changed, editText(lang, 'lineLeftToo', { count: left })])
    : changed
}

function noteText(lang: Lang, note: WorkNote): string {
  const tx: PanelText = (key, params) => panelText(lang, key, params)
  const work: WorkText = (key, params) => workText(lang, key, params)
  switch (note.note) {
    case 'started': {
      const { count, changed } = note
      if (!changed) return tx('lineStarted', { count })
      return editText(lang, changed === count ? 'lineStarted' : 'lineStartedBoth', { count })
    }
    case 'made':
      return tx(note.asHwpx ? 'lineMadeAsHwpx' : 'lineMade', { name: nameOf(note.path) })
    case 'asking':
      return tx('lineAsking', { name: note.name, count: note.count })
    case 'stopped': {
      const { count, stop } = note
      return isBlocked(stop)
        ? `${blockedText(lang, work, stop)} ${tx('lineStopped', { count })}`
        : tx('lineStoppedWhy', { count, why: stopText(work, stop, true) })
    }
    case 'all-made': {
      const { count, changed } = note
      if (changed === undefined) return tx('lineAllMade', { count })
      return editText(lang, changed === count ? 'lineAll' : 'lineAllBoth', { count })
    }
    case 'changed':
      return changedLine(lang, note)
    case 'waits':
      return editText(lang, WAITS[note.for], { name: note.name })
    case 'answer-failed':
      return tx('lineAnswerFailed')
  }
}

/** A line of the app in the language of the screen, or as it was written when it says something new */
export const lineText = (lang: Lang, { note, summary }: AppLine): string =>
  note ? noteText(lang, note) : summary
