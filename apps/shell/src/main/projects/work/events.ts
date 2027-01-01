import type { ProjectId } from '@genoffice/project-store'
import type {
  ChangedCount,
  WaitsForDocument,
  WorkAi,
  WorkStop,
} from '@genoffice/project-store/work-api'
import type { DocumentJob } from './types'

interface FromChat {
  projectId: ProjectId
  /** The conversation the work was asked for in */
  chatId: string
}

/** What happened to work, told once and after it is on disk */
export type WorkEvent = FromChat &
  /** `changed`: how many of them exist and are changed; absent for none */
  (
    | { kind: 'started'; count: number; changed?: number }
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
        /** The document existed: what the changes came to */
        changed?: ChangedCount
        /** An open tab still shows the text of before */
        reopen?: 'stuck'
      }
    /** Once for each document and reason */
    | { kind: 'waits'; id: string; name: string; for: WaitsForDocument }
    | { kind: 'asking'; id: string; name: string; count: number }
    | { kind: 'stopped'; stop: WorkStop; ids: string[] }
    | {
        /** Every document of one message that was not taken off is made */
        kind: 'finished'
        /** The person's message */
        said: string
        /** Folder-relative, changed ones included */
        made: string[]
        /** How many of them existed and got changes; absent when none existed */
        changed?: number
        drive: boolean
        /** What the one that was made last was written with */
        ai: WorkAi | null
        /** What to answer now, once: absent when no answer was asked for or it was due before */
        answer?: string
      }
  )
