import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'
import { wikiFragmentPosition } from '../src/renderer/editor/wikilink'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
function editorFor(source: string) {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  editor.commands.setContent(source, { contentType: 'markdown' })
  return editor
}
it.each([
  '# **Setup**',
  '# Read `code`',
  '# Alpha &amp; Beta',
  '# **Bold** and *italic*',
  '# Plain',
])('can jump to the raw suggestion from %s', (source) => {
  const editor = editorFor(source)
  try {
    expect(
      wikiFragmentPosition(editor.state.doc, parseWikiHeads(source)[0]!.text, editor.markdown),
    ).toBe(1)
  } finally {
    editor.destroy()
  }
})
it('prefers an exact title over stripping literal markup', () => {
  const editor = editorFor('# Setup\n\n# \\*\\*Setup\\*\\*')
  try {
    expect(wikiFragmentPosition(editor.state.doc, '**Setup**', editor.markdown)).toBeGreaterThan(1)
  } finally {
    editor.destroy()
  }
})
