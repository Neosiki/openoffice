import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { resolve, basename } from 'node:path'
import { buildExtensions } from '../src/renderer/editor/extensions'
import type { WikiSuggestState } from '../src/renderer/editor/wikiSuggest'
import { resolveWikiLinks } from '../src/main/wiki-resolve'
function open(source: string, states: WikiSuggestState[] = []) {
  const e = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
      wikiSuggestController: {
        onOpen: (s) => states.push(s),
        onUpdate: (s) => states.push(s),
        onKeyDown: () => false,
        onClose() {},
      },
    }),
    content: '',
  })
  if (source) e.commands.setContent(source, { contentType: 'markdown' })
  return e
}
it.each(['Beta.txt', 'Beta.md'])(
  'resolves the selected file %s in a folder with a namesake',
  async (file) => {
    const root = resolve('sample-vault')
    const states: WikiSuggestState[] = []
    const editor = open('', states)

    try {
      editor.commands.insertContent('[[' + file)
      await new Promise((r) => setTimeout(r, 0))
      states.at(-1)!.command({
        kind: 'note',
        entry: { name: 'Beta', file, path: resolve(root, file), relPath: file },
      })
      const name = editor.state.doc.textContent.slice(2, -2)
      expect(name).toBe(file)
      const answers = await resolveWikiLinks(
        [name],
        { root, fromPath: resolve(root, 'Index.md') },
        {
          isFile: async (path) => ['Beta.md', 'Beta.txt'].includes(basename(path)),
          list: async () => ({ files: ['Beta.md', 'Beta.txt'], dirs: [] }),
        },
      )
      expect(basename(answers.get(name)!.path)).toBe(file)
    } finally {
      editor.destroy()
    }
  },
)
