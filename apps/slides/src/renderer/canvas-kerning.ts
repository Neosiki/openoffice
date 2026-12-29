import { Context } from 'konva/lib/Context'
import { Text } from 'konva/lib/shapes/Text'

/** The text node being drawn asked for no kerning (its `unkerned` attribute). */
let unkerned = false

/**
 * Chromium's default canvas `fontKerning: auto` kerns some fonts only partially
 * (Constantia measured 1.4% wider than its GPOS pairs say; Times New Roman and Arial
 * were unaffected) while PowerPoint applies the full pair table. Every Konva text
 * draw sets `font`, so hooking that attribute pins each context to full kerning, or to
 * none for a run the layout set without (below the rPr kern size, no `kern` table).
 */
export function installCanvasKerning(): void {
  const proto = Context.prototype as unknown as {
    setAttr(attr: string, val: unknown): void
    _context: CanvasRenderingContext2D
  }
  const base = proto.setAttr
  proto.setAttr = function (this: typeof proto, attr: string, val: unknown) {
    base.call(this, attr, val)
    if (attr === 'font' && this._context && 'fontKerning' in this._context)
      this._context.fontKerning = unkerned ? 'none' : 'normal'
  }
  const text = Text.prototype as unknown as {
    _sceneFunc(context: unknown): void
    getAttr(name: string): unknown
  }
  const draw = text._sceneFunc
  text._sceneFunc = function (this: typeof text, context: unknown) {
    unkerned = !!this.getAttr('unkerned')
    try {
      draw.call(this, context)
    } finally {
      unkerned = false
    }
  }
}
