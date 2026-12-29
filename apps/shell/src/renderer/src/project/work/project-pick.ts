import type { WorkAi } from '@genoffice/project-store/work-api'
import type { Work } from './use-work'

/**
 * The AI the conversation of a project has of its own; null: the app's own choice. undefined:
 * nobody can say yet, and then nothing is sent, for it could go to another one than was picked
 */
export function pickOf({ snapshot }: Pick<Work, 'snapshot'>): WorkAi | null | undefined {
  // a window without the bridge has no such settings at all
  if (!window.projectWorkApi) return null
  return snapshot?.settings.talkAi
}
