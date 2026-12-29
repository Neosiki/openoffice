/**
 * The pages that may open the microphone just now. The app refuses it to every page of a session
 * that does not say otherwise; an editor whose own button records asks for it here first, and
 * gives it back when it is done.
 */
import type { WebContents } from 'electron'

const granted = new Set<number>()

/** Lets the page's own frame open the microphone until it is given back or goes away. */
export function grantMicrophone(contents: Pick<WebContents, 'id' | 'once'>): void {
  if (granted.has(contents.id)) return
  granted.add(contents.id)
  contents.once('destroyed', () => granted.delete(contents.id))
  // a page loaded anew has not been asked by anyone
  contents.once('did-navigate', () => granted.delete(contents.id))
}

export function returnMicrophone(contents: Pick<WebContents, 'id'>): void {
  granted.delete(contents.id)
}

export const holdsMicrophone = (
  contents: Pick<WebContents, 'id'> | null,
  isMainFrame: boolean | undefined,
): boolean => contents !== null && isMainFrame === true && granted.has(contents.id)
