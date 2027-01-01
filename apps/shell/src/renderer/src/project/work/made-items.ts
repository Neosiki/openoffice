import type { BundleSnapshot, DocumentRow } from '@genoffice/project-store/bundle-api'
import type { WorkDocument, WorkSnapshot } from '@genoffice/project-store/work-api'

/** One line of a list of documents: a file of the folder, a document the AI was asked for, or both */
export type RowItem = {
  id: string
  /** Sources it was made from that read differently since */
  stale?: readonly string[]
} & ({ document: DocumentRow; work?: WorkDocument } | { document?: undefined; work: WorkDocument })

export const plainItem = (document: DocumentRow): RowItem => ({ id: document.path, document })

const samePath = (path: string) => path.normalize('NFC')

/** Where the file of a document of the work is; null while there is none */
function pathOf({ base, how, state }: WorkDocument): string | null {
  if (state.kind === 'done') return samePath(state.path)
  return how === 'edit' && base !== undefined ? samePath(base) : null
}

/**
 * Which work each document that is changed stands for: a line is about one of them. The first
 * that is not over, or else the last one
 */
function changing(jobs: readonly WorkDocument[]): Set<WorkDocument> {
  const chosen = new Map<string, WorkDocument>()
  for (const job of jobs) {
    const path = job.how === 'edit' ? pathOf(job) : null
    if (path === null) continue
    const known = chosen.get(path)
    if (!known || known.state.kind === 'done') chosen.set(path, job)
  }
  return new Set(chosen.values())
}

/**
 * The documents the person makes together with those the AI is asked for. The ones of
 * work that is not over stand first, made or not, in the order of their plans: a line
 * stays where it is while the work goes on. A file is one line, not two.
 */
export function madeItems(
  { made, reference }: Pick<BundleSnapshot, 'made' | 'reference'>,
  work: WorkSnapshot | null,
): RowItem[] {
  const stale = new Map(work?.stale?.map(({ path, sources }) => [samePath(path), sources]))
  const withStale = (item: RowItem): RowItem => {
    const sources = item.document && stale.get(samePath(item.document.path))
    return sources ? { ...item, stale: sources } : item
  }
  if (!work || work.documents.length === 0) return made.map(plainItem).map(withStale)
  const files = new Map(made.map((row) => [samePath(row.path), row]))
  const elsewhere = new Set(reference.map((row) => samePath(row.path)))
  // main lists the documents of work that is not over first, and counts them
  const open = work.progress?.total ?? 0
  const shown = changing(work.documents)

  const first: RowItem[] = []
  const later = new Map<DocumentRow, WorkDocument>()
  const placed = new Set<DocumentRow>()
  work.documents.forEach((job, index) => {
    const isEdit = job.how === 'edit'
    const isDone = job.state.kind === 'done'
    const path = pathOf(job)
    const document = path === null || (isEdit && !shown.has(job)) ? undefined : files.get(path)
    if (document && index >= open) later.set(document, job)
    else if (document) {
      placed.add(document)
      first.push({ id: job.id, document, work: job })
    } else if (!isDone) first.push({ id: job.id, work: job })
    // made, but not one of these documents: not listed yet, or no longer kept in line
    else if (!isEdit && job.state.kind === 'done' && !job.state.seen && !elsewhere.has(path!)) {
      first.push({ id: job.id, work: job })
    }
  })
  const rest = made
    .filter((document) => !placed.has(document))
    .map((document): RowItem => {
      const job = later.get(document)
      return job ? { ...plainItem(document), work: job } : plainItem(document)
    })
  return [...first, ...rest].map(withStale)
}

/** What was changed in the document; null for work that is not over or made a new one */
const changesOf = ({ work }: RowItem) =>
  work?.how === 'edit' && work.state.kind === 'done' ? (work.state.changed ?? null) : null

/**
 * Which one thing a line tells. In this order: that the AI works on it, asks or stopped, what the
 * document itself needs (it can't be changed, is old, says something else, has changed
 * places), that its sources changed, then that it is new or had nothing to change, then when it
 * was edited.
 */
export function toldBy(item: RowItem): 'work' | 'new' | 'stale' | 'unchanged' | 'document' {
  const { document, work, stale } = item
  // one that is not made has no file that could need something
  if (work && work.state.kind !== 'done') return 'work'
  if (document && document.state.kind !== 'idle') return 'document'
  if (document && stale && stale.length > 0) return 'stale'
  if (work?.state.kind !== 'done' || work.state.seen) return 'document'
  if (work.how !== 'edit') return 'new'
  const changed = changesOf(item)
  return changed && changed.made + changed.left === 0 ? 'unchanged' : 'document'
}
