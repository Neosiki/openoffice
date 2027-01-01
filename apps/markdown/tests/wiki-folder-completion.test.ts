import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { filterWikiNotes, type WikiSuggestState } from '../src/renderer/editor/wikiSuggest'
const entry = {
  path: '/vault/notes/Beta.md',
  name: 'Beta',
  file: 'Beta.md',
  relPath: 'notes\\Beta.md',
}
it('filters paths across separators', () => {
  expect(filterWikiNotes([entry], 'Notes/Be|Alias')).toEqual([entry])
  expect(filterWikiNotes([entry], 'other/Be')).toEqual([])
})
it('keeps the chosen path and alias', async () => {
  const states: WikiSuggestState[] = []
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: [],
      wikiSuggestController: {
        onOpen: (s) => states.push(s),
        onUpdate: (s) => states.push(s),
        onKeyDown: () => false,
        onClose() {},
      },
    }),
    content: '',
  })
  try {
    editor.commands.insertContent('[[notes/Be|Here')
    await new Promise((r) => setTimeout(r, 0))
    states.at(-1)!.command({ kind: 'note', entry })
    expect(editor.state.doc.textContent).toBe('[[notes/Beta|Here]]')
  } finally {
    editor.destroy()
  }
})
