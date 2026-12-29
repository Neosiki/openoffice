/**
 * Keeps Univer's fill-options and paste-options buttons off the phone.
 *
 * After any auto-fill, Univer's desktop `AutoFillPopupMenu` floats a small icon at the
 * filled range's bottom-right corner; hovering it opens a dropdown that refills as copy,
 * series or format only. On the phone the icon sat half off screen at the right edge,
 * was well under the 48px touch size, and has no hover. The phone's fill commands
 * already name the kind of fill ([Fill series down / right]) and one undo takes
 * a fill back, so the button is put back down as soon as Univer raises it.
 *
 * Univer raises it synchronously inside the fill command, so the lowering is deferred
 * to a microtask: lowering it from inside the subscription would reach the popup
 * before the raise does and leave it up.
 *
 * After a paste `ClipboardPopupMenu` floats the same kind of icon over the cells next to it; what it
 * offers is under [Paste special] in the cell menu.
 */
import { IAutoFillService } from '@univerjs/sheets'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

export function installNoOptionButtons(runtime: UniverRuntime): () => void {
  const injector = runtime.univer.__getInjector()
  let disposed = false
  const subscriptions = [injector.get(IAutoFillService), injector.get(ISheetClipboardService)].map(
    (service) =>
      service.showMenu$.subscribe((show) => {
        if (!show) return
        queueMicrotask(() => {
          if (!disposed) service.setShowMenu(false)
        })
      }),
  )
  return () => {
    disposed = true
    for (const subscription of subscriptions) subscription.unsubscribe()
  }
}
