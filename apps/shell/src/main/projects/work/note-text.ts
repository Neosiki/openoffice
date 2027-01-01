import { createI18n, type Lang } from '@genoffice/i18n'
import type { WaitsForDocument, WorkNote } from '@genoffice/project-store/work-api'
import { workTexts } from './texts'

/**
 * The app's lines of a chat in words. This app words a line on the screen itself; an older one
 * that opens the same chat shows these.
 */

const text = createI18n(workTexts('note'))

const WAITS = {
  unsaved: 'waitsUnsaved',
  held: 'waitsHeld',
  detached: 'waitsDetached',
  'ai-busy': 'waitsAiBusy',
  recovery: 'waitsRecovery',
  'same-document': 'waitsSameDocument',
} as const satisfies Record<WaitsForDocument, string>

/** Words of the app that stand in a plan */
export const workNoteOf = text

const nameOf = (path: string): string => path.split('/').at(-1) ?? path
export function workNoteText(lang: Lang, note: WorkNote): string {
  switch (note.note) {
    case 'started': {
      const { count, changed } = note
      return text(lang, changed === count ? 'startedChanging' : 'started', { count })
    }
    case 'stopped':
      return text(lang, note.stop.why === 'cannot' ? 'stoppedCannot' : 'stopped', {
        count: note.count,
      })
    case 'made':
      return text(lang, note.asHwpx ? 'madeAsHwpx' : 'made', { name: nameOf(note.path) })
    case 'asking':
      return text(lang, 'asking', { name: note.name, count: note.count })
    case 'all-made': {
      const { count, changed } = note
      if (changed === undefined) return text(lang, 'allMade', { count })
      return text(lang, changed === count ? 'allChanged' : 'allDone', { count })
    }
    case 'changed': {
      const { path, made, left } = note
      const name = nameOf(path)
      if (made === 0 && left === 0) return text(lang, 'nothingToChange', { name })
      return [
        ...(made > 0 ? [text(lang, 'changed', { name, count: made })] : []),
        ...(left > 0 ? [text(lang, 'leftAsWritten', { name, count: left })] : []),
      ].join(' ')
    }
    case 'waits':
      return text(lang, WAITS[note.for], { name: note.name })
    case 'answer-failed':
      return text(lang, 'answerFailed')
  }
}
