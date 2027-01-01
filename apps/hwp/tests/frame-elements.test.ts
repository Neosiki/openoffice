/**
 * The browser may hand the editor one of its own elements as an object of the app page around
 * it. The studio's `target instanceof Node` then took a press on a font in its font menu for a
 * press outside, closed the menu before the click, and the text kept its font (#1367).
 */
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { FRAME_ELEMENTS_MODULE, STUDIO_PATCHES, applyPatch } from '../scripts/rhwp-patches.mjs'
import { installFrameElements } from '../studio-plugin/frame-elements.mjs'

type Page = Window & typeof globalThis

function pages() {
  const app = new JSDOM('<iframe></iframe>', { url: 'http://localhost/' }).window as unknown as Page
  const editor = app.document.querySelector('iframe')!.contentWindow as Page
  // an element of the editor's page whose object belongs to the app page
  const button = editor.document.body.appendChild(app.document.createElement('button'))
  return { app, editor, button }
}

describe('elements of the editor frame', () => {
  it('are not recognised by the plain check when their object is the app page’s', () => {
    const { editor, button } = pages()
    expect(button.ownerDocument).toBe(editor.document)
    expect(button instanceof editor.Node).toBe(false)
  })

  it('are recognised under every class they belong to, and no other', () => {
    const { editor, button } = pages()
    expect(installFrameElements(editor)).toBe(true)
    expect(button instanceof editor.Node).toBe(true)
    expect(button instanceof editor.Element).toBe(true)
    expect(button instanceof editor.HTMLElement).toBe(true)
    expect(button instanceof editor.HTMLButtonElement).toBe(true)
    expect(button instanceof editor.HTMLInputElement).toBe(false)
    expect(editor.document.createTextNode('x') instanceof editor.Element).toBe(false)
  })

  it('keep the plain answer for everything else', () => {
    const { editor } = pages()
    installFrameElements(editor)
    const own = editor.document.createElement('input')
    expect(own instanceof editor.HTMLInputElement).toBe(true)
    expect(own instanceof editor.HTMLButtonElement).toBe(false)
    for (const value of [null, undefined, 'button', 1, {}, []]) {
      expect((value as object) instanceof editor.Node).toBe(false)
    }
    // a class of the studio's own under an element class answers for its own objects alone
    class Chip extends editor.HTMLElement {}
    expect(own instanceof Chip).toBe(false)
  })

  it('are left to the plain check in no frame, and in a page the editor may not read', () => {
    const { app } = pages()
    expect(installFrameElements(app)).toBe(false)
    const closed = {
      Node: class {},
      parent: {
        get Node(): never {
          throw new Error('SecurityError')
        },
      },
    }
    expect(installFrameElements(closed as unknown as Page)).toBe(false)
    expect(Object.hasOwn(closed.Node, Symbol.hasInstance)).toBe(false)
  })
})

it('the studio widens the check before it starts', () => {
  expect(STUDIO_PATCHES).toContain('studio-frame-elements')
  const first = "import { installMemoMarkers } from '@/ui/memo-markers';"
  expect(applyPatch('studio-frame-elements', `${first}\n`)).toBe(
    `import { installFrameElements } from '${FRAME_ELEMENTS_MODULE}';\ninstallFrameElements();\n${first}\n`,
  )
})
