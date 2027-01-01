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
it('retries a failed heading request and reuses the successful answer', async () => {
  invalidateWikiHeads()
  const wikiHeads = vi
    .fn()
    .mockRejectedValueOnce(new Error('note unavailable'))
    .mockResolvedValue([{ kind: 'heading', text: 'Top', level: 1 }])
  vi.stubGlobal('markdownApi', { wikiHeads })
  const { editor, states } = mount()
  try {
    editor.commands.insertContent('[[Project#')
    await tick()
    expect(states.at(-1)?.items).toEqual([])
    editor.commands.insertContent('T')
    await tick()
    expect(states.at(-1)?.items).toEqual([{ kind: 'heading', text: 'Top', level: 1 }])
    editor.commands.insertContent('o')
    await tick()
    expect(wikiHeads).toHaveBeenCalledTimes(2)
  } finally {
    editor.destroy()
    vi.unstubAllGlobals()
    invalidateWikiHeads()
  }
})
