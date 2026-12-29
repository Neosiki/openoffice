import type { BundleSnapshot, DocumentRow } from '@genoffice/project-store/bundle-api'
import type { WorkDocument, WorkSnapshot } from '@genoffice/project-store/work-api'

/** One line of a list of documents: a file of the folder, a document the AI was asked for, or both */
export type RowItem = { id: string } & (
  { document: DocumentRow; work?: WorkDocument } | { document?: undefined; work: WorkDocument }
)

export const plainItem = (document: DocumentRow): RowItem => ({ id: document.path, document })

/**
 * The documents the person makes together with those the AI is asked for. The ones of
 * work that is not over stand first, made or not, in the order of their plans: a line
 * stays where it is while the work goes on. A made file is one line, not two.
 */
export function madeItems(
  { made, reference }: Pick<BundleSnapshot, 'made' | 'reference'>,
  work: WorkSnapshot | null,
): RowItem[] {
  if (!work || work.documents.length === 0) return made.map(plainItem)
  const samePath = (path: string) => path.normalize('NFC')
  const files = new Map(made.map((row) => [samePath(row.path), row]))
  const elsewhere = new Set(reference.map((row) => samePath(row.path)))
  // main lists the documents of work that is not over first, and counts them
  const open = work.progress?.total ?? 0

  const first: RowItem[] = []
  const later = new Map<DocumentRow, WorkDocument>()
  const placed = new Set<DocumentRow>()
  work.documents.forEach((job, index) => {
    const path = job.state.kind === 'done' ? samePath(job.state.path) : null
    const document = path === null ? undefined : files.get(path)
    if (document && index >= open) later.set(document, job)
    else if (document) {
      placed.add(document)
      first.push({ id: job.id, document, work: job })
    } else if (job.state.kind !== 'done') first.push({ id: job.id, work: job })
    // made, but not one of these documents: not listed yet, or no longer kept in line
    else if (!job.state.seen && !elsewhere.has(path!)) first.push({ id: job.id, work: job })
  })
  const rest = made
    .filter((document) => !placed.has(document))
    .map((document): RowItem => {
      const job = later.get(document)
      return job ? { ...plainItem(document), work: job } : plainItem(document)
    })
  return [...first, ...rest]
}

/**
 * Which one thing a line tells. In this order: questions and a stop, what the document
 * itself needs (it can't be changed, is old, says something else, has changed places),
 * then that it is new, being written or waiting, then when it was edited.
 */
export function toldBy({ document, work }: RowItem): 'work' | 'new' | 'document' {
  // one that is not made has no file that could need something
  if (work && work.state.kind !== 'done') return 'work'
  if (document && document.state.kind !== 'idle') return 'document'
  return work?.state.kind === 'done' && !work.state.seen ? 'new' : 'document'
}
