import type { ProjectDocumentNow, ProjectOverview } from '@genoffice/project-store'
import type { WorkDocument } from '@genoffice/project-store/work-api'

/**
 * The short file list of the project's own tab and of runs without a window: the documents
 * the person makes, the most recent others and a count for each folder. The names of a folder
 * with hundreds of files were most of every request, and the tools find the rest.
 */

/** A folder with this many files or fewer is listed whole (tunable) */
export const LIST_ALL_UP_TO = 60
/** The files listed beside the documents the person makes, the last modified ones (tunable) */
export const RECENT_OTHERS = 30
/** The folders a count is given for, the fullest ones (tunable) */
export const FOLDERS_COUNTED = 40

type Listed = { relPath: string; ext: string }

/** `ProjectOverview` before it is known what the app does with the documents */
export interface FilesOverview extends Omit<ProjectOverview, 'documents'> {
  /** Folder-relative paths of the documents the person makes, as the files have them */
  made: string[]
}

const HANGUL: ReadonlySet<string> = new Set(['hwp', 'hwpx'])
const WORD: ReadonlySet<string> = new Set(['doc', 'docx'])

function foldersOf(files: readonly Listed[]): { path: string; files: number }[] {
  const counts = new Map<string, number>()
  for (const { relPath } of files) {
    const folder = relPath.slice(0, Math.max(0, relPath.lastIndexOf('/')))
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  return [...counts]
    .map(([path, count]) => ({ path, files: count }))
    .sort((a, b) => b.files - a.files || (a.path < b.path ? -1 : 1))
}

/** What to list of `all`, every file an AI may see in the order of the list */
export function shortList<T extends Listed>(
  all: readonly T[],
  isMade: (relPath: string) => boolean,
): { files: T[]; overview: FilesOverview } {
  const made = all.filter(({ relPath }) => isMade(relPath)).map(({ relPath }) => relPath)
  const isShort = all.length > LIST_ALL_UP_TO
  let others = 0
  const files = isShort
    ? all.filter(({ relPath }) => isMade(relPath) || ++others <= RECENT_OTHERS)
    : [...all]
  const folders = isShort ? foldersOf(all) : []
  return {
    files,
    overview: {
      short: isShort,
      made,
      folders: folders.slice(0, FOLDERS_COUNTED),
      foldersOmitted: Math.max(0, folders.length - FOLDERS_COUNTED),
      hangulDocuments: all.filter(({ ext }) => HANGUL.has(ext)).length,
      wordDocuments: all.filter(({ ext }) => WORD.has(ext)).length,
    },
  }
}

/** One document of the work, by the name it has or will have; `base` is where a changed one is */
export type HandedDocument = Pick<WorkDocument, 'name' | 'state' | 'how' | 'base'>

/**
 * The documents as they stand now: those handed to the app first, then the others the person
 * makes. One that `ignore` or a hidden folder keeps from the AI is not told of either.
 */
export function documentsNow(
  made: readonly string[],
  handed: readonly HandedDocument[],
  isVisible: (relPath: string) => boolean,
  keyOf: (relPath: string) => string,
): ProjectDocumentNow[] {
  const onDisk = new Map(made.map((path) => [keyOf(path), path]))
  const told = handed
    .map(({ name, state, how, base }) => {
      const own = how === 'edit' && base !== undefined ? base : name
      const path = state.kind === 'done' ? state.path : own
      return { path: onDisk.get(keyOf(path)) ?? path, work: state }
    })
    .filter(({ path }) => isVisible(path))
    // a document that was made and is changed now is told of once
    .filter(
      ({ path, work }, n, all) =>
        work.kind !== 'done' || !all.slice(n + 1).some((one) => keyOf(one.path) === keyOf(path)),
    )
  const named = new Set(told.map(({ path }) => keyOf(path)))
  return [...told, ...made.filter((path) => !named.has(keyOf(path))).map((path) => ({ path }))]
}
