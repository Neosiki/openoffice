import { expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { invalidateWikiHeads, type WikiSuggestState } from '../src/renderer/editor/wikiSuggest'
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
function mount() {
  const states: WikiSuggestState[] = []
  const editor = new Editor({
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
  return { states, editor }
}
it('keeps the note menu when a hash is part of the alias', async () => {
  invalidateWikiHeads()
  const wikiHeads = vi.fn(async () => [])
  vi.stubGlobal('markdownApi', { wikiHeads })
  const { editor, states } = mount()
  try {
    editor.commands.insertContent('[[Project|Issue #42')
    await tick()
    expect(wikiHeads).not.toHaveBeenCalled()
    expect(states.at(-1)?.createName).toBe('Project')
  } finally {
    editor.destroy()
    vi.unstubAllGlobals()
    invalidateWikiHeads()
  }
})
it('still looks up a fragment before an alias', async () => {
  const wikiHeads = vi.fn(async () => [])
  vi.stubGlobal('markdownApi', { wikiHeads })
  const { editor } = mount()
  try {
    editor.commands.insertContent('[[Project#Tasks|Issue #42')
    await tick()
    expect(wikiHeads).toHaveBeenCalledOnce()
  } finally {
    editor.destroy()
    vi.unstubAllGlobals()
    invalidateWikiHeads()
  }
})
