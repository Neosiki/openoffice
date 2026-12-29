import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { tiptapFindTarget } from '../src/renderer/editor/findTarget'

const options = { matchCase: false, wholeWord: false }
function open() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '<p>foo foo</p>',
  })
  const target = tiptapFindTarget(editor)
  target.search('foo', options, 0)
  return { editor, target }
}
it('does not replace unrelated text using stale offsets', () => {
  const { editor, target } = open()
  try {
    editor.commands.setContent('<p>bar baz</p>')
    target.replaceOne(0, 'xxx')
    expect(editor.getText()).toBe('bar baz')
    target.replaceAll('yyy')
    expect(editor.getText()).toBe('bar baz')
    target.search('baz', options, 0)
    target.replaceOne(0, 'new')
    expect(editor.getText()).toBe('bar new')
  } finally {
    editor.destroy()
  }
})
it('rechecks editability before replacing one or all matches', () => {
  const { editor, target } = open()
  try {
    editor.setEditable(false)
    target.replaceOne(0, 'xxx')
    expect(editor.getText()).toBe('foo foo')
    target.replaceAll('yyy')
    expect(editor.getText()).toBe('foo foo')
  } finally {
    editor.destroy()
  }
})
