import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
function copy(text: string) {
  const copied: string[] = []
  const editor = new Editor({
    editable: false,
    content: '<p>' + text + '</p>',
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
      blockLink: {
        getDocumentPath: () => '/vault/Note.md',
        write: (link) => {
          copied.push(link)
        },
      },
    }),
  })
  try {
    const allowed = editor.can().copyBlockLink()
    const done = editor.commands.copyBlockLink()
    return { allowed, done, copied, text: editor.getText() }
  } finally {
    editor.destroy()
  }
}
it('does not write a new marker in a read-only document', () => {
  expect(copy('Body')).toEqual({ allowed: false, done: false, copied: [], text: 'Body' })
})
it('allows copying an existing read-only target', () => {
  expect(copy('Body ^a1')).toEqual({
    allowed: true,
    done: true,
    copied: ['[[Note#^a1]]'],
    text: 'Body ^a1',
  })
})
