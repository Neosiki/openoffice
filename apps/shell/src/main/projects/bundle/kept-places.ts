import type { ProjectId } from '@genoffice/project-store'
import type { StoredKeptPlace } from '@genoffice/project-store/bundle-api'
import { samePath } from '../paths'
import type { AlignerDeps } from './aligner'
import type { StoredRun } from './copy-records'

/**
 * The kept places of a paragraph go with it when the app writes it anew. They stay under the
 * other hash as well, for the way back.
 */
export async function followKept(
  deps: Pick<AlignerDeps, 'platform' | 'updateBundle' | 'log'>,
  projectId: ProjectId,
  relPath: string,
  moved: StoredRun['moved'],
): Promise<void> {
  if (moved.length === 0) return
  try {
    await deps.updateBundle(projectId, (bundle) => {
      const has = (kept: readonly StoredKeptPlace[], entry: StoredKeptPlace) =>
        kept.some(
          ({ path, id, value, text }) =>
            path === entry.path && id === entry.id && value === entry.value && text === entry.text,
        )
      const added: StoredKeptPlace[] = []
      for (const entry of bundle.kept) {
        if (!samePath(entry.path, relPath, deps.platform)) continue
        for (const { from, to } of moved) {
          const next = { ...entry, text: to }
          if (entry.text === from && !has(bundle.kept, next) && !has(added, next)) added.push(next)
        }
      }
      return added.length > 0 ? { ...bundle, kept: [...bundle.kept, ...added] } : null
    })
  } catch (error) {
    deps.log('[bundle] kept places were not remembered', error)
  }
}
