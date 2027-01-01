import { expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import type { WikiSuggestState } from '../src/renderer/editor/wikiSuggest'
import type { WikiCreateNoteResult } from '../src/shared/ipc'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
it.each(['edit', 'switch', 'lock'])('skips a pending link completion after %s', async (mode) => {
  let finish!: (result: WikiCreateNoteResult) => void
  const pending = new Promise<WikiCreateNoteResult>((resolve) => {
    finish = resolve
  })
  const createWikiNote = vi.fn(() => pending)
  vi.stubGlobal('markdownApi', { createWikiNote, listWikiNotes: async () => [] })
  const states: WikiSuggestState[] = []
  let path = '/vault/A.md'
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
      wikiLink: { getDocumentPath: () => path },
      wikiSuggestController: {
        onOpen: (s) => states.push(s),
        onUpdate: (s) => states.push(s),
        onClose() {},
        onKeyDown: () => false,
      },
    }),
  })
  try {
    editor.commands.insertContent('See [[New')
    await tick()
    states.at(-1)!.create()
    expect(createWikiNote).toHaveBeenCalledOnce()
    if (mode === 'edit') editor.commands.setContent('<p>Changed text</p>')
    if (mode === 'switch') path = '/vault/B.md'
    if (mode === 'lock') editor.setEditable(false)
    const before = editor.state.doc.toJSON()
    finish({ ok: true, path: '/vault/New.md', target: 'New', fragment: '', created: true })
    await tick()
    expect(editor.state.doc.toJSON()).toEqual(before)
  } finally {
    editor.destroy()
    vi.unstubAllGlobals()
  }
})
