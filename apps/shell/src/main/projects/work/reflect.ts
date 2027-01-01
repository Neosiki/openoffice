import type { Lang } from '@genoffice/i18n'
import type { ProjectId } from '@genoffice/project-store'
import { WORK_LIMITS, type WorkFormat } from '@genoffice/project-store/work-api'
import { extOf, nameIn } from '../bundle/documents'
import { workNoteOf } from './note-text'
import type { AskedDocument } from './records'
import { summaryOf } from './request'
import type { SourceChanges } from './source-changes'

/** The document of a plan that brings what changed in its sources into it. Asks no model */

export interface ReflectDeps {
  changes: Pick<SourceChanges, 'of'>
  newId(): string
  language(): Lang
}

const WHAT =
  'The files this document was written from read differently now. Bring the document up to date with them, and leave everything else as it is. What the person wrote or changed in the document by hand stays, also where it says something else than the files.'

/** null: nothing changed in the sources of the document */
export async function reflectionOf(
  { changes, newId, language }: ReflectDeps,
  projectId: ProjectId,
  path: string,
): Promise<(AskedDocument & { base: string }) | null> {
  const found = await changes.of(projectId, path)
  if (!found) return null
  const { document } = found
  const sourceChanges = found.changes.slice(0, WORK_LIMITS.from)
  const from = sourceChanges.map((change) => change.path)
  const summary =
    from.length === 1
      ? workNoteOf(language(), 'reflectOne', { name: nameIn(from[0]!) })
      : workNoteOf(language(), 'reflectMany', { count: from.length })
  return {
    ...{ id: newId(), name: nameIn(document), format: extOf(document) as WorkFormat },
    ...{ how: 'edit', base: document, summary: summaryOf(summary), what: WHAT },
    ...{ from, after: [], sourceChanges },
  }
}
