/**
 * Which documents are Google Drive content themselves (decision 0085): one that is a copy of
 * a Drive file or was made of one stays that when the app writes it to another file. A window
 * that only read a Drive file is held back (`createDriveRunGuard`), but its document is not one.
 * Copies made outside the app are not seen here.
 */
import type { HandoffWebContents } from '@genoffice/electron-utils/generate-handoff'

export interface DriveDocumentsDeps {
  /** the file of the document a window shows, if it has one */
  documentOf(window: number): string | null
  isDriveCopy(path: string): boolean
  /** the window has Drive content: its document, or what it was given */
  holdsMaterials(window: number): boolean
  /** the window was given Drive content */
  mark(contents: HandoffWebContents): void
  /** this file holds Drive content, from now on and when the app starts again */
  markFile(path: string): void
}

export interface DriveDocuments {
  /** the new, untitled document of `contents` is made of these files */
  madeOf(contents: HandoffWebContents, paths: readonly string[]): void
  /** the new, untitled document of `contents` is what the AI of `window` made */
  madeIn(contents: HandoffWebContents, window: number): void
  /** the new document of `contents` is a copy of the one `window` shows */
  copyOf(contents: HandoffWebContents, window: number): void
  /** a window opens a file: the document it had before is gone */
  opened(window: number, path: string): void
  /** a window's document is in this file too. Asked before the window takes the new name */
  written(window: number, path: string): void
  /** the AI of `window` made this file */
  madeByAi(window: number, path: string): void
  /** a file was made of others */
  copied(sources: readonly string[], path: string): void
}

export function createDriveDocuments(deps: DriveDocumentsDeps): DriveDocuments {
  // windows whose document has no file yet, or still shows the name it had before
  const fromDrive = new Set<number>()
  const followed = new Set<number>()
  const follow = (contents: HandoffWebContents): void => {
    const id = contents.id
    if (contents.isDestroyed()) return
    deps.mark(contents)
    fromDrive.add(id)
    if (followed.has(id)) return
    followed.add(id)
    contents.once('destroyed', () => {
      fromDrive.delete(id)
      followed.delete(id)
    })
  }
  const markFile = (path: string): void => {
    if (!deps.isDriveCopy(path)) deps.markFile(path)
  }
  const isFromDrive = (window: number): boolean => {
    const current = deps.documentOf(window)
    return fromDrive.has(window) || (current !== null && deps.isDriveCopy(current))
  }
  return {
    madeOf(contents, paths) {
      if (paths.some(deps.isDriveCopy)) follow(contents)
    },
    madeIn(contents, window) {
      if (deps.holdsMaterials(window)) follow(contents)
    },
    copyOf(contents, window) {
      if (isFromDrive(window)) follow(contents)
    },
    opened(window, path) {
      if (deps.documentOf(window) !== path) fromDrive.delete(window)
    },
    written(window, path) {
      if (isFromDrive(window)) markFile(path)
    },
    madeByAi(window, path) {
      if (deps.holdsMaterials(window)) markFile(path)
    },
    copied(sources, path) {
      if (sources.some(deps.isDriveCopy)) markFile(path)
    },
  }
}
