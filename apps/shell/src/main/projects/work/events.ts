import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkStop } from '@genoffice/project-store/work-api'
import type { DocumentJob } from './types'

interface FromChat {
  projectId: ProjectId
  /** The conversation the work was asked for in */
  chatId: string
}

/** What happened to work, told once and after it is on disk */
export type WorkEvent = FromChat &
  (
    | { kind: 'started'; count: number }
    | {
        kind: 'made'
        /** As it was written, with its answers and everything it was asked for */
        job: DocumentJob
        path: string
        /** The AI's last words about it */
        said: string
        /** Files its runs read, folder-relative */
        read: string[]
        /** It, or the conversation it was asked for in, held Drive content */
        drive: boolean
        /** An .hwp was asked for and could not be made */
        asHwpx?: true
      }
    | { kind: 'asking'; id: string; name: string; count: number }
    | { kind: 'stopped'; stop: WorkStop; ids: string[] }
    | {
        /** Every document of one message that was not taken off is made */
        kind: 'finished'
        /** The person's message */
        said: string
        /** Folder-relative */
        made: string[]
        drive: boolean
        /** What the one that was made last was written with */
        ai: WorkAi | null
        /** What to answer now, once: absent when no answer was asked for or it was due before */
        answer?: string
      }
  )
