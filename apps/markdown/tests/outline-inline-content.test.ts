import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { collectOutline } from '../src/renderer/editor/outline'

it.each([
  { content: [{ type: 'inlineMath', attrs: { latex: 'x^2' } }], expected: 'x^2' },
  {
    content: [{ type: 'text', text: 'Part' }, { type: 'hardBreak' }, { type: 'text', text: 'one' }],
    expected: 'Part one',
  },
  {
    content: [{ type: 'image', attrs: { alt: 'Diagram', src: 'diagram.png' } }],
    expected: 'Diagram',
  },
])('includes $expected in the outline', ({ content, expected }) => {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: {
        onOpen: () => {},
        onUpdate: () => {},
        onKeyDown: () => false,
        onClose: () => {},
      },
      slashItems: () => [],
    }),
    content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content }] },
  })
  try {
    expect(collectOutline(editor)).toEqual([{ text: expected, level: 2, pos: 0 }])
  } finally {
    editor.destroy()
  }
})
