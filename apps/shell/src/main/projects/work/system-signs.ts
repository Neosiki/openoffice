import { Notification, powerSaveBlocker } from 'electron'
import type { SystemNotice } from './attention'

/** Electron's side of `attention.ts` */

/** Held, because one that is collected as garbage hears no click any more */
const shown = new Set<Notification>()

export function showSystemNotice({ title, body, onClick }: SystemNotice): void {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body })
  shown.add(notification)
  notification.on('failed', () => shown.delete(notification))
  notification.on('click', () => {
    shown.delete(notification)
    onClick()
  })
  notification.show()
}

let blocker: number | null = null

export function keepPcAwake(isOn: boolean): void {
  if (isOn) blocker ??= powerSaveBlocker.start('prevent-app-suspension')
  else if (blocker !== null) {
    powerSaveBlocker.stop(blocker)
    blocker = null
  }
}
