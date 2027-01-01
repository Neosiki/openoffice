import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
it.each(['[[Note]]', '![[Photo.png]]'])(
  'preserves the rich-text link label %s alongside unmarked wiki text',
  (label) => {
    const editor = new Editor({
      extensions: buildExtensions({
        slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
        slashItems: () => [],
      }),
    })
    try {
      const { schema, tr } = editor.state
      const link = schema.marks.link!.create({ href: 'https://example.org/' })
      const linked = schema.text(label, [link])
      editor.view.dispatch(
        tr.insert(1, [linked, schema.text(' [[Other]]')]).setMeta('uiEvent', 'paste'),
      )
      const paragraph = editor.state.doc.firstChild!
      expect(paragraph.firstChild?.eq(linked)).toBe(true)
      expect(paragraph.lastChild?.marks.map((mark) => mark.type.name)).toContain('wikiLink')
    } finally {
      editor.destroy()
    }
  },
)
