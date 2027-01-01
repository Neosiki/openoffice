/**
 * The pages that may open the microphone just now. The app refuses it to every page of a session
 * that does not say otherwise; an editor whose own button records asks for it here first, and
 * gives it back when it is done.
 */
import type { WebContents } from 'electron'

const granted = new Set<number>()
const listeners = new Set<(id: number) => void>()

/** Lets the page's own frame open the microphone until it is given back or goes away. */
export function grantMicrophone(contents: Pick<WebContents, 'id' | 'once'>): void {
  if (granted.has(contents.id)) return
  granted.add(contents.id)
  for (const listener of listeners) listener(contents.id)
  contents.once('destroyed', () => granted.delete(contents.id))
  // a page loaded anew has not been asked by anyone
  contents.once('did-navigate', () => granted.delete(contents.id))
}

export function returnMicrophone(contents: Pick<WebContents, 'id'>): void {
  granted.delete(contents.id)
}

/** Whether a page has it now, of those `which` asks about. */
export const isMicrophoneLent = (which: (id: number) => boolean): boolean =>
  [...granted].some(which)

/** Hears the id of every page that gets it. There is one microphone, so another may have to stop. */
export function onMicrophoneGranted(listener: (id: number) => void): void {
  listeners.add(listener)
}

export const holdsMicrophone = (
  contents: Pick<WebContents, 'id'> | null,
  isMainFrame: boolean | undefined,
): boolean => contents !== null && isMainFrame === true && granted.has(contents.id)
