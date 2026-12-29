import { expect, it } from 'vitest'
import { join } from 'node:path'
import { MAX_INDEX_FILES, wikiTags, type VaultFs } from '../src/main/wiki-index'

it.each([false, true])('enforces the note cap across sibling folders (%s)', async (nested) => {
  const root = nested ? 'index-siblings' : 'index-flat'
  const files = Array.from({ length: MAX_INDEX_FILES + 3 }, (_, i) => i + '.md')
  let reads = 0
  const fs: VaultFs = {
    list: async (dir) => {
      if (nested && dir === root) return { files: [], dirs: ['a', 'b'] }
      const notes = !nested ? files : dir === join(root, 'a') ? files.slice(0, -4) : files.slice(-4)
      return { files: ['cover.png', ...notes], dirs: [] }
    },
    isFile: async () => true,
    mtimeMs: async () => 1,
    read: async () => {
      reads++
      return '#note'
    },
  }
  const tags = await wikiTags(root, fs)
  expect(reads).toBe(MAX_INDEX_FILES)
  expect(tags[0]?.files).toHaveLength(MAX_INDEX_FILES)
  await wikiTags(root, fs)
  expect(reads).toBe(MAX_INDEX_FILES)
})
