import { expect, it } from 'vitest'
import { join } from 'node:path'
import { resolveWikiLinks, type WikiFs } from '../src/main/wiki-resolve'

const root = 'vault'
const fs: WikiFs = {
  isFile: async () => false,
  list: async () => ({
    files: ['Plan.txt', 'Plan.markdown', 'Plan.md', 'Map.png', 'Map.md'],
    dirs: [],
  }),
}
const options = { root, fromPath: join(root, 'Index.md') }
it('honors note preference even when text files come first in a listing', async () => {
  const result = await resolveWikiLinks(['Plan#Next', 'Plan.txt'], options, fs)
  expect(result.get('Plan#Next')).toEqual({
    path: join(root, 'Plan.md'),
    fragment: 'Next',
    found: true,
  })
  expect(result.get('Plan.txt')?.path).toBe(join(root, 'Plan.txt'))
})
it('keeps explicit media targets distinct from a same-stem note', async () => {
  const result = await resolveWikiLinks(['Map', 'Map.png'], options, fs)
  expect(result.get('Map')?.path).toBe(join(root, 'Map.md'))
  expect(result.get('Map.png')?.path).toBe(join(root, 'Map.png'))
})
