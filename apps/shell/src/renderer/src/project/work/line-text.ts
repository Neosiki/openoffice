import type { Lang } from '@genoffice/i18n'
import type { WorkNote } from '@genoffice/project-store/work-api'
import type { AppLine } from '../../kb-ask-project'
import { nameOf } from '../document-path'
import { blockedText, isBlocked, stopText } from './stop-text'
import { panelText, workText, type PanelText, type WorkText } from './work-text'

function noteText(lang: Lang, note: WorkNote): string {
  const tx: PanelText = (key, params) => panelText(lang, key, params)
  const work: WorkText = (key, params) => workText(lang, key, params)
  switch (note.note) {
    case 'started':
      return tx('lineStarted', { count: note.count })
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
    case 'all-made':
      return tx('lineAllMade', { count: note.count })
    case 'answer-failed':
      return tx('lineAnswerFailed')
  }
}

/** A line of the app in the language of the screen, or as it was written when it says something new */
export const lineText = (lang: Lang, { note, summary }: AppLine): string =>
  note ? noteText(lang, note) : summary
