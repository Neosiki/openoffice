import type { ProjectId } from '@genoffice/project-store'
import type { StoredBundle, StoredBundleDocument } from '@genoffice/project-store/bundle-api'
import { comparablePath } from '../paths'
import type { VisibleFile, VisibleFileLister } from '../project-files'
import type { ProjectAiVisibility, ProjectGuide } from '../project-guide'
import type { ReadDocumentState } from './state'
import { pathOnDisk } from './standing'
import type { BundleDocument, BundleReader } from './types'

/**
 * A project's folder as it is now, and where the documents `bundle.json` names are in it.
 * A document that was renamed outside the app is found again by what it held when it was last
 * read, when only one file nobody knows holds just that.
 */

/** The parts of the project guide the linked documents need */
export type BundleGuide = Pick<
  ProjectGuide,
  | 'getProject'
  | 'projectRoot'
  | 'trustState'
  | 'isUnwritable'
  | 'readBundle'
  | 'updateBundle'
  | 'aiVisibility'
>

export interface ProjectFolder {
  id: ProjectId
  root: string
  bundle: StoredBundle
  /** `bundle.json` was written by a newer app */
  newer: boolean
  visibility: ProjectAiVisibility
  /** What an AI may see, the most recently changed first */
  files: VisibleFile[]
}

/** Null when the project is not listed or its folder is gone */
export async function readFolder(
  guide: BundleGuide,
  list: VisibleFileLister,
  id: ProjectId,
): Promise<ProjectFolder | null> {
  const file = await guide.readBundle(id)
  const visibility = file && (await guide.aiVisibility(id))
  if (!visibility) return null
  const { bundle, newer } = file
  return {
    id,
    root: visibility.root,
    bundle,
    newer,
    visibility,
    files: await list(visibility),
  }
}

export const nameIn = (relPath: string): string => relPath.slice(relPath.lastIndexOf('/') + 1)

export function extOf(relPath: string): string {
  const name = nameIn(relPath)
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** Folder-relative paths as keys: one per document, however it is spelled */
export const pathKeys =
  (platform: NodeJS.Platform) =>
  (relPath: string): string =>
    comparablePath(relPath, platform)

/** `path` after `from` (itself or a folder above it) became `to`; null when it is not below */
export function rebased(
  path: string,
  from: string,
  to: string,
  keyOf: (relPath: string) => string,
): string | null {
  const [segments, old] = [path.split('/'), from.split('/')]
  const isBelow =
    segments.length >= old.length && old.every((name, n) => keyOf(name) === keyOf(segments[n]!))
  return isBelow ? [to, ...segments.slice(old.length)].join('/') : null
}

/** A document the person makes, where it is on disk */
export interface MadeDocument {
  entry: StoredBundleDocument
  /** `relPath` is the one of `entry`: kept places and links name the document so */
  document: BundleDocument
  /** Null for one an AI may not see any more (hidden, or left out by `ignore`): not in the lists */
  file: VisibleFile | null
}

export interface Located {
  made: MadeDocument[]
  /** Documents that were renamed outside the app: `bundle.json` still has `from` */
  renamed: { from: string; to: string }[]
}

type Remembered = Readonly<Record<string, ReadDocumentState>>

export async function locate(
  { root, bundle, files }: Pick<ProjectFolder, 'root' | 'bundle' | 'files'>,
  remembered: Remembered,
  {
    platform,
    reader,
    awayFrom,
  }: {
    platform: NodeJS.Platform
    reader: Pick<BundleReader, 'hashOf'>
    /** Those of the paths that are not on this PC */
    awayFrom(paths: readonly string[]): Promise<ReadonlySet<string>>
  },
): Promise<Located> {
  const keyOf = pathKeys(platform)
  const listed = new Map(files.map((file) => [keyOf(file.relPath), file]))
  const made: MadeDocument[] = []
  const gone: StoredBundleDocument[] = []
  const at = (entry: StoredBundleDocument, path: string, file: VisibleFile | null) =>
    made.push({ entry, document: { relPath: entry.path, path, ext: extOf(entry.path) }, file })

  for (const entry of bundle.documents) {
    if (entry.role !== 'made') continue
    const file = listed.get(keyOf(entry.path))
    const path = file?.path ?? (await pathOnDisk(root, entry.path))
    if (path === null) gone.push(entry)
    else at(entry, path, file ?? null)
  }

  const renamed: Located['renamed'] = []
  const known = new Set(bundle.documents.map(({ path }) => keyOf(path)))
  for (const entry of gone) {
    const last = remembered[entry.path]
    if (!last?.hash) continue
    const alike = files.filter(
      ({ relPath, sizeBytes }) => sizeBytes === last.size && !known.has(keyOf(relPath)),
    )
    const away = alike.length > 0 ? await awayFrom(alike.map(({ path }) => path)) : null
    const same: VisibleFile[] = []
    for (const file of alike) {
      if (!away!.has(file.path) && (await reader.hashOf(file.path)) === last.hash) same.push(file)
    }
    const [file, another] = same
    if (!file || another) continue
    known.add(keyOf(file.relPath))
    renamed.push({ from: entry.path, to: file.relPath })
    at({ ...entry, path: file.relPath }, file.path, file)
  }
  return { made, renamed }
}
