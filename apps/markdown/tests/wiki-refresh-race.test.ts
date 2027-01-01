import { afterEach, expect, it, vi } from 'vitest'
import {
  refreshWikiNotes,
  invalidateWikiNotes,
  wikiSuggestItems,
} from '../src/renderer/editor/wikiSuggest'
import type { WikiNoteEntry } from '../src/shared/ipc'

afterEach(() => {
  vi.unstubAllGlobals()
  invalidateWikiNotes()
})
function listing(name: string) {
  let finish!: () => void
  const result = new Promise<WikiNoteEntry[]>((resolve) => {
    const file = name + '.md'
    finish = () => resolve([{ name, file, path: '/vault/' + file, relPath: file }])
  })
  return { result, finish }
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
it.each([true, false])(
  'keeps the latest listing when the first request finishes first: %s',
  async (firstWins) => {
    const old = listing('Old')
    const fresh = listing('New')
    const listWikiNotes = vi.fn().mockReturnValueOnce(old.result).mockReturnValueOnce(fresh.result)
    vi.stubGlobal('markdownApi', { listWikiNotes })
    refreshWikiNotes()
    invalidateWikiNotes()
    if (firstWins) {
      old.finish()
      await tick()
      expect(wikiSuggestItems('')).toEqual([])
      refreshWikiNotes()
      fresh.finish()
    } else {
      fresh.finish()
      await tick()
      old.finish()
    }
    await tick()
    expect(wikiSuggestItems('').map((entry) => entry.file)).toEqual(['New.md'])
    expect(listWikiNotes).toHaveBeenCalledTimes(2)
  },
)
