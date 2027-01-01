import type { ProjectId } from '@genoffice/project-store'
import type {
  AlignPreview,
  AlignResult,
  BundleDone,
  ChangeList,
  DocumentRefusal,
  DocumentRole,
  RevertResult,
  StoredBundle,
} from '@genoffice/project-store/bundle-api'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import type { atomicWriteFile } from '../../atomic-write'
import type { BundleUpdateResult } from '../project-guide'
import { Alignment } from './align'
import { CopyStore } from './copies'
import { DocumentWriter } from './document-write'
import type { BundleChange } from './file'
import { AlignMarks } from './marks'
import { PreviewStore, type PreviewInput } from './preview'
import { ChangedDocuments } from './revert'
import { Revisions, type RevisionDeps } from './revisions'
import { standing } from './standing'
import type { BundleDocument, BundleReader } from './types'

/**
 * Shows the places that hold an old value, changes the documents after the person's click,
 * and takes that back (decision 0287).
 *
 * With `revisions.ts`, which puts in what an AI was asked to change, this is the part of the app
 * that changes documents nobody has open. Three rules hold for
 * every write: it is decided inside the write whether the file may be written at all
 * (`standing.ts`), the bytes of before and a record are on disk first (`copies.ts`), and a
 * failure leaves the file as it was (`document-write.ts`).
 *
 * Everything of the app around it is handed in, so that it runs without a window.
 */

/** What the app's windows say about a document */
export type OpenState =
  | 'closed'
  | 'clean'
  /** Unsaved changes, a close question or a memo being written; also when nobody can say */
  | 'dirty'
  /** An AI answers or waits for an answer in a window that shows it */
  | 'busy'
  /** In a window of its own */
  | 'detached'

export interface AlignerDeps {
  reader: BundleReader
  /** The app's data folder; the copies go below it */
  dataDir: string
  platform: NodeJS.Platform
  now(): number
  /** Letters, digits, `-` and `_` only: names a file */
  newId(): string
  /** The projects on the list whose folder is there, with its canonical path */
  projects(): readonly { id: ProjectId; root: string }[]
  /** `bundle.json` as it is now; null when it cannot be read */
  readBundle(projectId: ProjectId): Promise<StoredBundle | null>
  updateBundle(projectId: ProjectId, change: BundleChange): Promise<BundleUpdateResult>
  roleOf(projectId: ProjectId, relPath: string): DocumentRole | null | Promise<DocumentRole | null>
  /** False for a hidden or ignored file */
  visibility(projectId: ProjectId, relPath: string): boolean | Promise<boolean>
  isCloudOnly(path: string): boolean | Promise<boolean>
  /** A promise only while a window has to be asked for its unsaved changes */
  openStateOf(path: string): OpenState | Promise<OpenState>
  /** Whether a crash-recovery copy of the document waits for the person's answer */
  leftoverCopyOf(path: string): boolean
  /** An editor shows the document now */
  isShown(path: string): boolean
  /** The spellings under which windows hold the file: each is what an editor's save locks */
  openPathsOf(path: string): readonly string[]
  reopenFile(path: string): Promise<'ok' | 'stuck' | 'none'>
  /** The file changed: lists and the search index read it again */
  noteWritten(path: string): void
  /**
   * Asked right before other shared values are written into a document, or are taken back out;
   * what it answers with is called right after that
   */
  aligning?(projectId: ProjectId, relPath: string): Promise<() => Promise<void>>
  /** Asks the person where to save a copy; null when they changed their mind */
  chooseExportPath(suggestedName: string): Promise<string | null>
  /** Never gets text of a document */
  log(message: string, error?: unknown): void
  /** `atomicWriteFile` of the shell; tests make it fail */
  writeFile: typeof atomicWriteFile
}

export interface Aligner {
  /** Why a document may not be written now, or null. For the screens: a write asks for itself */
  whyNot(projectId: ProjectId, document: BundleDocument): Promise<DocumentRefusal | null>
  preview(projectId: ProjectId, input: PreviewInput): AlignPreview
  /** Nobody sees the previews of the project any more. An alignment that runs goes on */
  forgetPreviews(projectId: ProjectId): void
  apply(projectId: ProjectId, previewId: string, placeIds: readonly string[]): Promise<AlignResult>
  keep(projectId: ProjectId, previewId: string, placeIds: readonly string[]): Promise<BundleDone>
  forgetKept(projectId: ProjectId, only: { shared?: string; path?: string }): Promise<BundleDone>
  /** Unconfirmed changed places per document, also of documents that are gone */
  unconfirmed(projectId: ProjectId): Promise<Record<string, number>>
  /** Of the same, what AIs did */
  byAi(projectId: ProjectId): ReturnType<CopyStore['byAi']>
  /** Every document of which a copy from before some change is kept, whatever it is by now */
  copied(projectId: ProjectId): Promise<string[]>
  changes(projectId: ProjectId, relPath: string): Promise<ChangeList | null>
  confirm(projectId: ProjectId, relPath: string): Promise<BundleDone>
  revert(projectId: ProjectId, relPath: string, options: { force: boolean }): Promise<RevertResult>
  undoRevert(
    projectId: ProjectId,
    relPath: string,
    options: { force: boolean },
  ): Promise<RevertResult>
  exportCopy(projectId: ProjectId, relPath: string): Promise<BundleDone>
  /** What an AI is asked to change in the documents */
  revisions: Revisions
  /** The document has a password now: nothing of it may stay readable in the copies */
  forgetProtected(path: string): Promise<void>
  /** The unconfirmed changed places of a document, over every project that holds it */
  marksOf(path: string): Promise<AlignMark[]>
  /** `path` is that of the document whose changed places are other ones now */
  onMarksChanged(listener: (path: string) => void): () => void
  /** A document or a folder was renamed or moved inside the app */
  moved(oldPath: string, newPath: string): Promise<void>
  /** Once when the app starts: old copies, and what a crash left half done */
  cleanUp(): Promise<void>
}

export function createAligner(deps: RevisionDeps): Aligner {
  const copies = new CopyStore(deps)
  const writer = new DocumentWriter(deps)
  const marks = new AlignMarks(deps, copies)
  const previews = new PreviewStore(deps.newId)
  const alignment = new Alignment(deps, { copies, writer, marks, previews })
  const changed = new ChangedDocuments(deps, { copies, writer, marks })
  const rootOf = (id: ProjectId) => deps.projects().find((project) => project.id === id)?.root

  return {
    async whyNot(projectId, document) {
      const root = rootOf(projectId)
      if (root === undefined) return 'gone'
      return standing(deps, { projectId, root, document, needsRole: true })
    },
    preview: (projectId, input) => previews.make(projectId, input),
    forgetPreviews: (projectId) => previews.forget(projectId),
    apply: (projectId, previewId, placeIds) => alignment.apply(projectId, previewId, placeIds),
    keep: (projectId, previewId, placeIds) => alignment.keep(projectId, previewId, placeIds),
    forgetKept: (projectId, only) => alignment.forgetKept(projectId, only),
    unconfirmed: (projectId) => copies.unconfirmed(projectId),
    byAi: (projectId) => copies.byAi(projectId),
    copied: (projectId) => copies.copied(projectId),
    changes: (projectId, relPath) => changed.changes(projectId, relPath),
    confirm: (projectId, relPath) => changed.confirm(projectId, relPath),
    revert: (projectId, relPath, options) => changed.revert(projectId, relPath, options),
    undoRevert: (projectId, relPath, options) => changed.undoRevert(projectId, relPath, options),
    exportCopy: (projectId, relPath) => changed.exportCopy(projectId, relPath),
    revisions: new Revisions(deps, { copies, writer, marks }),
    forgetProtected: (path) => changed.forgetProtected(path),
    marksOf: (path) => marks.of(path),
    onMarksChanged: (listener) => marks.onChanged(listener),
    moved: (oldPath, newPath) => changed.moved(oldPath, newPath),
    cleanUp: () => changed.cleanUp(),
  }
}
