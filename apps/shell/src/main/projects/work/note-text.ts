import { createI18n, type Lang } from '@genoffice/i18n'
import type { WorkNote } from '@genoffice/project-store/work-api'
import { workTexts } from './texts'

/**
 * The app's lines of a chat in words. This app words a line on the screen itself; an older one
 * that opens the same chat shows these.
 */

const text = createI18n(workTexts('note'))

export function workNoteText(lang: Lang, note: WorkNote): string {
  switch (note.note) {
    case 'started':
    case 'stopped':
      return text(lang, note.note, { count: note.count })
    case 'made': {
      const name = note.path.split('/').at(-1) ?? note.path
      return text(lang, note.asHwpx ? 'madeAsHwpx' : 'made', { name })
    }
    case 'asking':
      return text(lang, 'asking', { name: note.name, count: note.count })
    case 'all-made':
      return text(lang, 'allMade', { count: note.count })
    case 'answer-failed':
      return text(lang, 'answerFailed')
  }
}
