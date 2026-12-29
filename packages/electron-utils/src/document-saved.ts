/**
 * "This document was just written to its file": every editor main whose format
 * can belong to a project's linked documents says so after each save that
 * succeeded, the ordinary one, an automatic one, Save As and a first save.
 * Exports, recovery copies and temporary files are not saves.
 *
 * Unlike the editors' "saved to a new path" hooks, which keep the tab title and
 * the recent files right, this is about the content: a listener may read the
 * file again. It never gets the content itself.
 *
 * In-process and Electron-free.
 */

export interface DocumentWritten {
  /** the file the document lives in now */
  path: string
  /** the window the document is open in */
  webContentsId: number
  /** the app saved by itself (autosave); false when the person asked */
  auto: boolean
}

export type DocumentWrittenListener = (written: DocumentWritten) => unknown

// Symbol.for: the listeners survive multiple bundled copies of this module (see
// navigation-guard.ts), so what an editor's copy notes reaches the shell's
const LISTENERS = Symbol.for('genoffice.document-written-listeners')

function listeners(): Set<DocumentWrittenListener> {
  const holder = globalThis as unknown as Record<symbol, Set<DocumentWrittenListener> | undefined>
  return (holder[LISTENERS] ??= new Set())
}

/**
 * Say that a document's save succeeded. Returns at once: the listeners run
 * after the current task, so the save's answer never waits for them, and none
 * of their failures comes back here.
 */
export function noteDocumentWritten({ path, webContentsId, auto }: DocumentWritten): void {
  const hearing = [...listeners()]
  setImmediate(() => {
    for (const listener of hearing) {
      if (!listeners().has(listener)) continue
      // an async function, so a throw and a rejection end in the same place
      void (async () => listener({ path, webContentsId, auto }))().catch((err: unknown) => {
        console.warn('[document-saved] a listener failed:', err)
      })
    }
  })
}

export interface DocumentMade {
  /** the file that was written */
  path: string
  /** the window whose document it is in another format, or whose AI made it */
  webContentsId?: number
  /** the AI of the window made it, of whatever its conversation holds */
  byAi?: boolean
  /** files it was made of, besides the window's document */
  sources?: readonly string[]
}

const MADE = Symbol.for('genoffice.document-made-listener')

/**
 * Say that a file was made out of a document or a conversation: an export, or a
 * document the AI wrote. A save of the document itself is told by the editors'
 * "saved to a new path" hooks. Heard at once, so that what the file is made of
 * is known before anything opens it.
 */
export function noteDocumentMade(made: DocumentMade): void {
  const holder = globalThis as unknown as Record<symbol, ((made: DocumentMade) => void) | null>
  try {
    holder[MADE]?.(made)
  } catch (err) {
    console.warn('[document-saved] a made file could not be noted:', err)
  }
}

/** The shell's listener for made files; null clears it */
export function onDocumentMade(listener: ((made: DocumentMade) => void) | null): void {
  const holder = globalThis as unknown as Record<symbol, typeof listener>
  holder[MADE] = listener
}

/** Hear every document save of this process; returns the unsubscribe */
export function onDocumentWritten(listener: DocumentWrittenListener): () => void {
  listeners().add(listener)
  return () => {
    listeners().delete(listener)
  }
}
