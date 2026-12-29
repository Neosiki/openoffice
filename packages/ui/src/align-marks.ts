import { useEffect, useRef } from 'react'
import type { ProjectFolderApi } from '@genoffice/project-store'
import type { AlignMark } from '@genoffice/project-store/align-marks'

/**
 * The places the app changed in this window's document to match its project's shared
 * content (decision 0287), while the person has not confirmed them. Main keeps them;
 * an editor asks when it opened the document and shows them with the yellow marks it
 * has for an AI's change (decision 0151). This is the asking; finding the places and
 * drawing them is the editor's own.
 */

export type AlignMarksBridge = Partial<Pick<ProjectFolderApi, 'alignMarks' | 'onAlignMarksChanged'>>

const beforeAiRequest = new Set<() => void>()

/** A request is about to go to an AI: the marks go, like those of the AI's last change */
export function endAlignMarks(): void {
  for (const end of [...beforeAiRequest]) end()
}

/**
 * Tells `show` which places to mark in the document that was just opened: all of them
 * each time, an empty list to take them off. It is not called while there is nothing to
 * mark or to take off. The result ends it (and takes them off).
 */
export function followAlignMarks(
  show: (marks: readonly AlignMark[]) => void,
  bridge: AlignMarksBridge | null | undefined = (
    globalThis as { projectFolderApi?: AlignMarksBridge }
  ).projectFolderApi,
): () => void {
  if (typeof bridge?.alignMarks !== 'function') return () => undefined
  let ended = false
  let shown = false
  let asked = 0

  const put = (marks: readonly AlignMark[]) => {
    if (marks.length === 0 && !shown) return
    shown = marks.length > 0
    try {
      show(marks)
    } catch {
      // marks are only a help: a document that cannot show them stays as it is
    }
  }
  const ask = async () => {
    const mine = ++asked
    const marks = await bridge.alignMarks!().catch(() => null)
    if (marks && !ended && mine === asked) put(marks)
  }
  const end = () => {
    if (ended) return
    ended = true
    beforeAiRequest.delete(end)
    offChanged?.()
    put([])
  }

  beforeAiRequest.add(end)
  const offChanged = bridge.onAlignMarksChanged?.(() => void ask())
  void ask()
  return end
}

/**
 * `followAlignMarks` for the document an editor shows. `opened` is null until it is
 * loaded and drawn, and another value each time a document was opened.
 */
export function useAlignMarks(opened: unknown, show: (marks: readonly AlignMark[]) => void): void {
  const latest = useRef(show)
  latest.current = show
  useEffect(() => {
    if (opened === null || opened === undefined) return
    return followAlignMarks((marks) => latest.current(marks))
  }, [opened])
}
