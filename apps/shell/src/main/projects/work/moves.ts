import { nameIn } from '../bundle/documents'
import type { AskedDocument, StoredJob, StoredOrder, StoredPlan } from './records'

/** The work after files or folders of the project got other paths; `now` gives the one of today */

type Now = (path: string) => string

function document<T extends AskedDocument>(one: T, now: Now): T {
  const from = one.from.map(now)
  const sourceChanges = one.sourceChanges?.map((change) => ({ ...change, path: now(change.path) }))
  const moved = { ...one, from, ...(sourceChanges && { sourceChanges }) }
  if (one.base === undefined) return moved
  const base = now(one.base)
  // a document that is changed is called what its file is called
  return { ...moved, base, ...(one.how === 'edit' && { name: nameIn(base) }) }
}

export const movedPlan = (plan: StoredPlan, now: Now): StoredPlan => ({
  ...plan,
  documents: plan.documents.map((one) => document(one, now)),
  ...(plan.cannot && {
    cannot: plan.cannot.map((one) => ({
      ...one,
      path: now(one.path),
      ...(one.document && { document: document(one.document, now) }),
    })),
  }),
})

const movedJob = (job: StoredJob, now: Now): StoredJob => ({
  ...document(job, now),
  read: job.read.map(now),
  state: job.state.kind === 'done' ? { ...job.state, path: now(job.state.path) } : job.state,
})

export const movedJobs = <T extends Pick<StoredOrder, 'jobs'>>(owner: T, now: Now): T => ({
  ...owner,
  jobs: owner.jobs.map((job) => movedJob(job, now)),
})
