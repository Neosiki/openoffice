import { describe, expect, it } from 'vitest'
import { Context } from 'konva/lib/Context'
import { Text } from 'konva/lib/shapes/Text'
import { installCanvasKerning } from '../src/renderer/canvas-kerning'

describe('installCanvasKerning', () => {
  it('pins full kerning on every context that sets a font', () => {
    installCanvasKerning()
    const raw = { font: '', fontKerning: 'auto' } as unknown as CanvasRenderingContext2D
    const ctx = Object.create(Context.prototype) as {
      _context: CanvasRenderingContext2D
      setAttr(attr: string, val: unknown): void
    }
    ctx._context = raw
    ctx.setAttr('fillStyle', 'red')
    expect(raw.fontKerning).toBe('auto')
    ctx.setAttr('font', '16px Arial')
    expect(raw.font).toBe('16px Arial')
    expect(raw.fontKerning).toBe('normal')
  })

  it('draws a text node without kerning when its layout applied none, and only that one', () => {
    // Stands in for Konva's drawing of a text node, which starts by setting the font
    const text = Text.prototype as unknown as { _sceneFunc(context: unknown): void }
    const own = text._sceneFunc
    text._sceneFunc = (context) => (context as Context).setAttr('font', '16px Arial')
    try {
      installCanvasKerning()
      const raw = { font: '', fontKerning: 'auto' }
      const context = Object.assign(Object.create(Context.prototype), { _context: raw })
      const drawnWith = (attrs: Record<string, unknown>): string => {
        text._sceneFunc.call({ getAttr: (name: string) => attrs[name] }, context)
        return raw.fontKerning
      }
      expect(drawnWith({ unkerned: true })).toBe('none')
      expect(drawnWith({})).toBe('normal')
    } finally {
      text._sceneFunc = own
    }
  })
})
