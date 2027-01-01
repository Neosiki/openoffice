import type { QuestionCardAnswer, QuestionSurfaceView } from '@genoffice/agent-core'
import type { ChangedCount, WorkFormat, WorkStop } from '@genoffice/project-store/work-api'
import type { StoredJob, StoredState } from './records'

/** What can happen to one document that is asked for */
export type JobEvent =
  /** It got a place: it is written, or goes on with its answer */
  | { type: 'begin' }
  | { type: 'ask'; view: QuestionSurfaceView }
  /** `turn`: answered documents go in the order of their answers */
  | { type: 'answer'; answer: QuestionCardAnswer; turn: number }
  /** Its run ended although the answer had come: another one goes on */
  | { type: 'again'; turn: number }
  | { type: 'stop'; stop: WorkStop; at: number }
  | { type: 'resume' }
  /** The run of an `edit` is over: what is left is to put its changes into the document */
  | { type: 'ready'; said: string }
  /** The document is not free: its changes wait */
  | { type: 'hold' }
  /** `changed`: of a document that existed */
  | { type: 'made'; path: string; format: WorkFormat; at: number; changed?: ChangedCount }

const FROM: Record<JobEvent['type'], readonly StoredState['kind'][]> = {
  begin: ['waiting'],
  ask: ['writing'],
  answer: ['asking'],
  again: ['writing'],
  stop: ['waiting', 'writing', 'asking'],
  resume: ['stopped'],
  ready: ['writing'],
  hold: ['writing'],
  // stopped: its file turned out to be in the project already
  made: ['writing', 'stopped'],
}

/** The document after `event`; null when that cannot happen to it now, and nothing changes */
export function advance(job: StoredJob, event: JobEvent): StoredJob | null {
  if (!FROM[event.type].includes(job.state.kind)) return null
  switch (event.type) {
    case 'begin':
      return { ...job, state: { kind: 'writing' }, begun: true }
    case 'ask':
      return { ...job, state: { kind: 'asking' }, question: event.view }
    case 'answer': {
      const { question, ...rest } = job
      if (!question) return null
      return {
        ...rest,
        state: { kind: 'waiting', first: event.turn },
        answered: [...job.answered, { view: question, answer: event.answer }],
      }
    }
    case 'again':
      return { ...job, state: { kind: 'waiting', first: event.turn } }
    case 'stop':
      return { ...job, state: { kind: 'stopped', stop: event.stop, at: event.at } }
    case 'resume':
      // an open question still needs its answer: no model is called without one
      return { ...job, state: { kind: job.question ? 'asking' : 'waiting' } }
    case 'ready':
      return job.how === 'edit' ? { ...job, ready: { said: event.said } } : null
    case 'hold':
      return job.ready ? { ...job, state: { kind: 'waiting' } } : null
    case 'made': {
      const { draft: _draft, landing: _landing, question: _question, ready: _ready, ...rest } = job
      const { changed } = event
      return {
        ...rest,
        name: event.path.split('/').at(-1) || job.name,
        format: event.format,
        answered: [],
        madeAt: event.at,
        state: { kind: 'done', path: event.path, seen: false, ...(changed && { changed }) },
      }
    }
  }
}
