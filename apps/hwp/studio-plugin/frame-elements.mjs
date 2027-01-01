/**
 * The editor's own elements, recognised whichever window their script object came from.
 *
 * The editor runs in a frame of the app's page, and the two pages can reach each other. The
 * browser drops the script object of an element nothing holds on to and makes it again when
 * it is next asked for, now and then as the app page's object. Such an element is still in the
 * editor's page and works as before, but the editor's `target instanceof Node` says no: each
 * window has its own Node. The studio asks that in some thirty places. Its font menu took a
 * press on a font for a press outside, closed before the click came, and the text kept its
 * font (#1367); its dialogs ask the same way whether a key was typed in a field.
 *
 * The check is widened here once, for the element classes of this window only.
 */

/** Module specifier the studio-frame-elements patch imports; build-studio.mjs aliases it. */
export const FRAME_ELEMENTS_MODULE = '@ieum/frame-elements'

/**
 * Makes `instanceof` with this window's Node and every class under it also take the same
 * class of the window around it. Returns whether it did: an editor in no frame, or in the
 * frame of a page it may not read, is left as it is.
 */
export function installFrameElements(win = globalThis) {
  const outer = win.parent
  if (!outer || outer === win) return false
  try {
    if (typeof outer.Node !== 'function') return false
  } catch {
    return false
  }
  const isInstance = Function.prototype[Symbol.hasInstance]
  // the classes under Node inherit its static methods, so this one answers for all of them
  Object.defineProperty(win.Node, Symbol.hasInstance, {
    configurable: true,
    value(value) {
      if (isInstance.call(this, value)) return true
      if (value === null || typeof value !== 'object' || win[this.name] !== this) return false
      const twin = outer[this.name]
      return typeof twin === 'function' && isInstance.call(twin, value)
    },
  })
  return true
}
